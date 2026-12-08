import { Ellipsis, Plus, Search, Users } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { appelerApi } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { Avatar } from '../composants/Avatar.jsx';
import { Button, IconButton } from '../composants/Button.jsx';
import { EmptyState, ErrorState, Skeleton } from '../composants/Etats.jsx';
import { FenetreDesactivation, FenetreUtilisateur } from '../composants/FenetreUtilisateur.jsx';
import { Interrupteur } from '../composants/Interrupteur.jsx';
import { PageHeader } from '../composants/PageHeader.jsx';
import { PuceFiltre } from '../composants/PuceFiltre.jsx';
import { TRAIT_ICONE } from '../styles/icones.js';
import { LIBELLES_ROLE } from '../styles/libelles.js';
import { socket } from '../tempsReel/socket.js';
import { formaterDerniereConnexion } from '../utils/dates.js';
import styles from './Utilisateurs.module.css';

// « Utilisateurs » (VIGIE-37, docs/ecrans/12-administration.md) : l'ADMIN liste, ajoute, modifie
// et désactive les comptes. La liste est courte (quelques dizaines de comptes) : elle est chargée
// en entier et filtrée ici, sans aller-retour avec le serveur à chaque frappe.

const OPTIONS_ROLE = Object.entries(LIBELLES_ROLE).map(([valeur, libelle]) => ({
  valeur,
  libelle,
}));
const OPTIONS_ETAT = [
  { valeur: 'actif', libelle: 'Actifs' },
  { valeur: 'inactif', libelle: 'Inactifs' },
];

// « Lea » trouve « Léa » : on compare sans accents ni majuscules
const sansAccent = (texte) => texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const nomComplet = (utilisateur) => `${utilisateur.prenom} ${utilisateur.nom}`;

function Chargement() {
  return (
    <div aria-busy="true" aria-label="Chargement des utilisateurs">
      {[1, 2, 3, 4].map((n) => (
        <div key={n} className={styles.ligneSquelette}>
          <Skeleton largeur={32} hauteur={32} rond />
          <Skeleton largeur="40%" hauteur={12} />
          <Skeleton largeur={80} hauteur={20} />
          <Skeleton largeur={96} hauteur={12} />
        </div>
      ))}
    </div>
  );
}

function Ligne({ utilisateur, moi, onModifier, onBasculer }) {
  const nom = nomComplet(utilisateur);
  return (
    <tr className={utilisateur.actif ? '' : styles.inactif}>
      <td>
        <div className={styles.personne}>
          <Avatar
            id={utilisateur._id}
            prenom={utilisateur.prenom}
            nom={utilisateur.nom}
            taille={32}
          />
          <div className={styles.textesPersonne}>
            <span className={styles.nom}>{nom}</span>
            <span className={styles.email} title={utilisateur.email}>
              {utilisateur.email}
            </span>
          </div>
        </div>
      </td>
      <td>
        <span className={styles.role}>{LIBELLES_ROLE[utilisateur.role]}</span>
      </td>
      <td className={`${styles.connexion} chiffres`}>
        {utilisateur.enLigne
          ? 'en ligne'
          : formaterDerniereConnexion(utilisateur.derniereConnexion)}
      </td>
      <td>
        <Interrupteur
          actif={utilisateur.actif}
          libelle={`Compte de ${nom}`}
          onChange={(actif) => onBasculer(utilisateur, actif)}
          disabled={moi}
          title={moi ? 'Vous ne pouvez pas désactiver votre propre compte' : undefined}
        />
      </td>
      <td className={styles.colonneMenu}>
        <IconButton icone={Ellipsis} libelle={`Modifier ${nom}`} onClick={onModifier} />
      </td>
    </tr>
  );
}

export function Utilisateurs() {
  const { utilisateur: connecte } = useAuth();
  const [utilisateurs, setUtilisateurs] = useState(null); // null : chargement
  const [erreur, setErreur] = useState(false);
  const [recherche, setRecherche] = useState('');
  const [roles, setRoles] = useState([]);
  const [etats, setEtats] = useState([]);
  // { type: 'AJOUTER' | 'MODIFIER' | 'DESACTIVER', utilisateur }
  const [fenetre, setFenetre] = useState(null);
  const [message, setMessage] = useState(null);

  // Une réponse arrivée après une requête plus récente est ignorée
  const derniere = useRef(0);
  const charger = useCallback(() => {
    const numero = ++derniere.current;
    appelerApi('/utilisateurs')
      .then((liste) => {
        if (numero !== derniere.current) return;
        setUtilisateurs(liste);
        setErreur(false);
      })
      .catch(() => {
        if (numero === derniere.current) setErreur(true);
      });
  }, []);

  useEffect(() => {
    charger();
  }, [charger]);

  // Temps réel : un autre administrateur a modifié un compte (room « administration »)
  useEffect(() => {
    socket.on('utilisateur:modifie', charger);
    return () => socket.off('utilisateur:modifie', charger);
  }, [charger]);

  const fermer = () => setFenetre(null);

  async function enregistrer(champs) {
    if (fenetre.type === 'AJOUTER') {
      await appelerApi('/utilisateurs', { methode: 'POST', corps: champs });
      setMessage(`Compte de ${champs.prenom} ${champs.nom} créé.`);
    } else {
      await appelerApi(`/utilisateurs/${fenetre.utilisateur._id}`, {
        methode: 'PATCH',
        corps: champs,
      });
      setMessage(`Compte de ${champs.prenom} ${champs.nom} enregistré.`);
    }
    fermer();
    charger();
  }

  async function changerEtat(utilisateur, actif) {
    await appelerApi(`/utilisateurs/${utilisateur._id}`, { methode: 'PATCH', corps: { actif } });
    setMessage(`Compte de ${nomComplet(utilisateur)} ${actif ? 'réactivé' : 'désactivé'}.`);
    fermer();
    charger();
  }

  // Réactiver est sans risque ; désactiver passe par la confirmation destructive (fiche 12)
  function basculer(utilisateur, actif) {
    if (actif) {
      changerEtat(utilisateur, true).catch((err) => setMessage(err.message));
    } else {
      setFenetre({ type: 'DESACTIVER', utilisateur });
    }
  }

  const texte = sansAccent(recherche.trim());
  const affiches = (utilisateurs ?? []).filter(
    (u) =>
      (!texte || sansAccent(`${nomComplet(u)} ${u.email}`).includes(texte)) &&
      (!roles.length || roles.includes(u.role)) &&
      (!etats.length || etats.includes(u.actif ? 'actif' : 'inactif')),
  );
  const filtree = Boolean(texte || roles.length || etats.length);

  let contenu;
  if (erreur) {
    contenu = (
      <ErrorState
        titre="Impossible de charger les utilisateurs"
        texte="Le serveur ne répond pas. Réessayez dans un instant."
        onReessayer={() => {
          setErreur(false);
          setUtilisateurs(null);
          charger();
        }}
      />
    );
  } else if (!utilisateurs) {
    contenu = (
      <div className={styles.carte}>
        <Chargement />
      </div>
    );
  } else if (!affiches.length) {
    contenu = filtree ? (
      <EmptyState
        icone={Search}
        titre="Aucun utilisateur ne correspond"
        texte="Essayez un autre nom, un autre e-mail ou élargissez les filtres."
        action={
          <Button
            variante="secondaire"
            onClick={() => {
              setRecherche('');
              setRoles([]);
              setEtats([]);
            }}
          >
            Effacer les filtres
          </Button>
        }
      />
    ) : (
      <EmptyState icone={Users} titre="Aucun utilisateur pour l’instant" />
    );
  } else {
    contenu = (
      <div className={styles.carte}>
        <div className={styles.defilement}>
          <table className={styles.tableau}>
            <thead>
              <tr>
                <th scope="col">Utilisateur</th>
                <th scope="col">Rôle</th>
                <th scope="col">Dernière connexion</th>
                <th scope="col">État</th>
                <th scope="col">
                  <span className="visuellement-cache">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {affiches.map((utilisateur) => (
                <Ligne
                  key={utilisateur._id}
                  utilisateur={utilisateur}
                  moi={utilisateur._id === connecte.id}
                  onModifier={() => setFenetre({ type: 'MODIFIER', utilisateur })}
                  onBasculer={basculer}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader />
      <div className={styles.page}>
        <div className={styles.titre}>
          <h1 className="text-display-lg">Utilisateurs</h1>
          <Button icone={Plus} onClick={() => setFenetre({ type: 'AJOUTER', utilisateur: null })}>
            Ajouter un utilisateur
          </Button>
        </div>

        <div className={styles.filtres} role="search">
          <div className={styles.recherche}>
            <Search size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
            <input
              type="search"
              className={styles.champ}
              placeholder="Nom ou e-mail"
              aria-label="Rechercher un utilisateur par nom ou e-mail"
              value={recherche}
              onChange={(event) => setRecherche(event.target.value)}
            />
          </div>
          <PuceFiltre libelle="Rôle" valeurs={roles} options={OPTIONS_ROLE} onChange={setRoles} />
          <PuceFiltre libelle="Actifs" valeurs={etats} options={OPTIONS_ETAT} onChange={setEtats} />
        </div>

        {/* Confirmation d'une action, annoncée au lecteur d'écran */}
        <p className={styles.message} role="status">
          {message}
        </p>

        {contenu}
      </div>

      {(fenetre?.type === 'AJOUTER' || fenetre?.type === 'MODIFIER') && (
        <FenetreUtilisateur
          // Une fenêtre neuve par compte : ses champs repartent de ce compte
          key={fenetre.utilisateur?._id ?? 'nouveau'}
          ouverte
          utilisateur={fenetre.utilisateur}
          moi={fenetre.utilisateur?._id === connecte.id}
          onFermer={fermer}
          onValider={enregistrer}
          onDesactiver={() => setFenetre({ type: 'DESACTIVER', utilisateur: fenetre.utilisateur })}
        />
      )}
      {fenetre?.type === 'DESACTIVER' && (
        <FenetreDesactivation
          ouverte
          utilisateur={fenetre.utilisateur}
          onFermer={fermer}
          onConfirmer={() => changerEtat(fenetre.utilisateur, false)}
        />
      )}
    </>
  );
}
