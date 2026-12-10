import { Ellipsis, Plus, Server } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { appelerApi } from '../api.js';
import { Avatar } from '../composants/Avatar.jsx';
import { Button, IconButton } from '../composants/Button.jsx';
import { EmptyState, ErrorState, Skeleton } from '../composants/Etats.jsx';
import { FenetreService } from '../composants/FenetreService.jsx';
import { Interrupteur } from '../composants/Interrupteur.jsx';
import { PageHeader } from '../composants/PageHeader.jsx';
import { IconeService } from '../styles/icones.js';
import { LIBELLES_DOMAINE } from '../styles/libelles.js';
import { socket } from '../tempsReel/socket.js';
import styles from './Utilisateurs.module.css';
import stylesServices from './ServicesAdministration.module.css';
import { useNotifications } from '../notifications/NotificationsContext.jsx';

// « Services » (VIGIE-60, docs/ecrans/12-administration.md) : l'ADMIN gère le catalogue (nom,
// domaine, actif) et désigne le technicien responsable de chaque service, à qui les nouveaux
// tickets sont attribués automatiquement (VIGIE-54). Même gabarit que l'écran Utilisateurs, dont
// on reprend les styles de page et de tableau.

const nomComplet = (personne) => `${personne.prenom} ${personne.nom}`;

function Chargement() {
  return (
    <div aria-busy="true" aria-label="Chargement des services">
      {[1, 2, 3, 4].map((n) => (
        <div key={n} className={stylesServices.ligneSquelette}>
          <Skeleton largeur={18} hauteur={18} rond />
          <Skeleton largeur="40%" hauteur={12} />
          <Skeleton largeur={80} hauteur={12} />
          <Skeleton largeur={120} hauteur={12} />
        </div>
      ))}
    </div>
  );
}

function Ligne({ service, responsable, onModifier, onBasculer }) {
  // Le service « Autre » (seul au domaine À qualifier) ne peut pas être désactivé (règle de l'API)
  const autre = service.domaine === 'A_QUALIFIER';
  return (
    <tr className={service.actif ? '' : styles.inactif}>
      <td>
        <div className={stylesServices.service}>
          <IconeService nom={service.nom} size={18} className={stylesServices.icone} />
          <span className={styles.nom}>{service.nom}</span>
        </div>
      </td>
      <td className={stylesServices.domaine}>{LIBELLES_DOMAINE[service.domaine]}</td>
      <td>
        {responsable ? (
          <div className={styles.personne}>
            <Avatar
              id={responsable._id}
              prenom={responsable.prenom}
              nom={responsable.nom}
              taille={24}
            />
            <span>{nomComplet(responsable)}</span>
          </div>
        ) : (
          <span className="texte-secondaire">Aucun</span>
        )}
      </td>
      <td>
        <Interrupteur
          actif={service.actif}
          libelle={`Service ${service.nom}`}
          onChange={(actif) => onBasculer(service, actif)}
          disabled={autre}
          title={autre ? 'Le service « Autre » ne peut pas être désactivé' : undefined}
        />
      </td>
      <td className={styles.colonneMenu}>
        <IconButton icone={Ellipsis} libelle={`Modifier ${service.nom}`} onClick={onModifier} />
      </td>
    </tr>
  );
}

export function ServicesAdministration() {
  const [donnees, setDonnees] = useState(null); // null : chargement ; { services, gestionnaires }
  const [erreur, setErreur] = useState(false);
  // { service } : service à modifier, ou null pour « Ajouter »
  const [fenetre, setFenetre] = useState(null);
  // Confirmations et refus en toast : un message au-dessus du tableau le décalait (décision du 10/12)
  const { afficherToast } = useNotifications();

  // Les services et les gestionnaires actifs (noms des responsables, choix de la fenêtre) arrivent
  // ensemble. Une réponse arrivée après une requête plus récente est ignorée.
  const derniere = useRef(0);
  const charger = useCallback(() => {
    const numero = ++derniere.current;
    Promise.all([appelerApi('/services/admin'), appelerApi('/tickets/gestionnaires')])
      .then(([services, gestionnaires]) => {
        if (numero !== derniere.current) return;
        setDonnees({ services, gestionnaires });
        setErreur(false);
      })
      .catch(() => {
        if (numero === derniere.current) setErreur(true);
      });
  }, []);

  useEffect(() => {
    charger();
  }, [charger]);

  // Temps réel (room « administration ») : un autre administrateur a modifié un service, ou un
  // compte (un gestionnaire désactivé n'est plus responsable de rien)
  useEffect(() => {
    socket.on('service:modifie', charger);
    socket.on('utilisateur:modifie', charger);
    return () => {
      socket.off('service:modifie', charger);
      socket.off('utilisateur:modifie', charger);
    };
  }, [charger]);

  const fermer = () => setFenetre(null);

  async function enregistrer(champs) {
    if (fenetre.service) {
      const service = await appelerApi(`/services/${fenetre.service._id}`, {
        methode: 'PATCH',
        corps: champs,
      });
      afficherToast(`Service ${service.nom} enregistré.`);
    } else {
      const service = await appelerApi('/services', { methode: 'POST', corps: champs });
      afficherToast(`Service ${service.nom} créé.`);
    }
    fermer();
    charger();
  }

  // Désactiver un service est réversible (il n'est plus proposé à la création, les tickets le
  // gardent) : pas de confirmation, comme sur la capture
  function basculer(service, actif) {
    appelerApi(`/services/${service._id}`, { methode: 'PATCH', corps: { actif } })
      .then(() => {
        afficherToast(`Service ${service.nom} ${actif ? 'réactivé' : 'désactivé'}.`);
        charger();
      })
      .catch((err) => afficherToast(err.message, { erreur: true }));
  }

  let contenu;
  if (erreur) {
    contenu = (
      <ErrorState
        titre="Impossible de charger les services"
        texte="Le serveur ne répond pas. Réessayez dans un instant."
        onReessayer={() => {
          setErreur(false);
          setDonnees(null);
          charger();
        }}
      />
    );
  } else if (!donnees) {
    contenu = (
      <div className={styles.carte}>
        <Chargement />
      </div>
    );
  } else if (!donnees.services.length) {
    contenu = (
      <EmptyState
        icone={Server}
        titre="Aucun service pour l’instant"
        texte="Ajoutez le premier service du catalogue."
      />
    );
  } else {
    // Un responsable absent de la liste (compte désactivé depuis) ne reçoit plus rien : « Aucun »
    const parId = new Map(donnees.gestionnaires.map((g) => [g._id, g]));
    contenu = (
      <div className={styles.carte}>
        <div className={styles.defilement}>
          <table className={`${styles.tableau} ${stylesServices.tableau}`}>
            <thead>
              <tr>
                <th scope="col">Service</th>
                <th scope="col">Domaine</th>
                <th scope="col">Technicien responsable</th>
                <th scope="col">État</th>
                <th scope="col">
                  <span className="visuellement-cache">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {donnees.services.map((service) => (
                <Ligne
                  key={service._id}
                  service={service}
                  responsable={parId.get(service.technicienResponsable)}
                  onModifier={() => setFenetre({ service })}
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
          <h1 className="text-display-lg">Services</h1>
          <Button icone={Plus} onClick={() => setFenetre({ service: null })}>
            Ajouter
          </Button>
        </div>

        {contenu}
      </div>

      {fenetre && (
        <FenetreService
          // Une fenêtre neuve par service : ses champs repartent de ce service
          key={fenetre.service?._id ?? 'nouveau'}
          ouverte
          service={fenetre.service}
          gestionnaires={donnees?.gestionnaires ?? []}
          onFermer={fermer}
          onValider={enregistrer}
        />
      )}
    </>
  );
}
