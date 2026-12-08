import { useState } from 'react';
import { DESCRIPTIONS_ROLE, LIBELLES_ROLE } from '../styles/libelles.js';
import { Button } from './Button.jsx';
import { TextField } from './Champs.jsx';
import { ChoiceGroup } from './ChoiceCard.jsx';
import { Modal } from './Modal.jsx';
import styles from './FenetreUtilisateur.module.css';

// Fenêtres de l'écran « Utilisateurs » (VIGIE-37, fiche 12) : ajouter ou modifier un compte, et
// confirmer une désactivation. Les règles (rôle, e-mail, son propre compte) sont vérifiées par l'API ;
// ici, on évite seulement de proposer ce qu'elle refuserait.

// Ordre des cartes de la capture : Client, Gestionnaire / Administrateur, Lecteur
const ROLES_AFFICHES = ['CLIENT', 'GESTIONNAIRE', 'ADMIN', 'LECTEUR'];
const OPTIONS_ROLE = ROLES_AFFICHES.map((role) => ({
  valeur: role,
  titre: LIBELLES_ROLE[role],
  description: DESCRIPTIONS_ROLE[role],
}));

const nomComplet = (utilisateur) => `${utilisateur.prenom} ${utilisateur.nom}`;

/**
 * @param utilisateur compte à modifier, ou null pour « Ajouter un utilisateur »
 * @param moi         c'est le compte de l'administrateur connecté : ni rôle, ni désactivation
 * @param onValider   (champs) => promesse ; rejetée avec le message de l'API
 * @param onDesactiver ouvre la confirmation de désactivation
 */
export function FenetreUtilisateur({
  ouverte,
  utilisateur,
  moi,
  onFermer,
  onValider,
  onDesactiver,
}) {
  const creation = !utilisateur;
  const [champs, setChamps] = useState({
    prenom: utilisateur?.prenom ?? '',
    nom: utilisateur?.nom ?? '',
    email: utilisateur?.email ?? '',
    role: utilisateur?.role ?? null,
    motDePasse: '',
  });
  const [envoye, setEnvoye] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState(null);

  const modifier = (cle) => (event) => setChamps({ ...champs, [cle]: event.target.value });
  // Messages sous les champs, après un premier essai d'envoi seulement
  const manque = (cle) => envoye && !champs[cle].trim() && 'Champ obligatoire';
  const erreurMotDePasse = envoye && champs.motDePasse.length < 8 && '8 caractères au minimum';

  async function enregistrer(event) {
    event.preventDefault();
    setEnvoye(true);
    const incomplet =
      !champs.prenom.trim() ||
      !champs.nom.trim() ||
      !champs.email.trim() ||
      !champs.role ||
      (creation && champs.motDePasse.length < 8);
    if (incomplet) return;

    const { motDePasse, ...modifiables } = champs;
    // Son propre rôle n'est pas envoyé : il ne peut pas changer (critère de VIGIE-37)
    if (moi) delete modifiables.role;
    setEnCours(true);
    setErreur(null);
    try {
      await onValider(creation ? { ...modifiables, motDePasse } : modifiables);
    } catch (err) {
      setErreur(err.message);
      setEnCours(false);
    }
  }

  return (
    <Modal
      ouverte={ouverte}
      titre={creation ? 'Ajouter un utilisateur' : `Modifier ${nomComplet(utilisateur)}`}
      onFermer={onFermer}
    >
      <form className={styles.formulaire} onSubmit={enregistrer} noValidate>
        <div className={styles.deuxColonnes}>
          <TextField
            libelle="Prénom"
            obligatoire
            value={champs.prenom}
            onChange={modifier('prenom')}
            maxLength={60}
            autoComplete="off"
            erreur={manque('prenom')}
          />
          <TextField
            libelle="Nom"
            obligatoire
            value={champs.nom}
            onChange={modifier('nom')}
            maxLength={60}
            autoComplete="off"
            erreur={manque('nom')}
          />
        </div>
        <TextField
          libelle="E-mail"
          obligatoire
          type="email"
          value={champs.email}
          onChange={modifier('email')}
          maxLength={120}
          autoComplete="off"
          erreur={manque('email')}
        />
        {creation && (
          // Pas encore d'e-mail d'invitation (VIGIE-22) : l'administrateur transmet ce mot de passe
          <TextField
            libelle="Mot de passe provisoire"
            obligatoire
            type="text"
            value={champs.motDePasse}
            onChange={modifier('motDePasse')}
            maxLength={72}
            autoComplete="new-password"
            aide="8 caractères au minimum, à transmettre à la personne."
            erreur={erreurMotDePasse}
          />
        )}
        {moi ? (
          <p className={styles.note}>
            Rôle : {LIBELLES_ROLE[utilisateur.role]}. Vous ne pouvez pas retirer votre propre rôle
            Administrateur.
          </p>
        ) : (
          <ChoiceGroup
            question="Rôle"
            obligatoire
            moyenne
            options={OPTIONS_ROLE}
            valeur={champs.role}
            onChange={(role) => setChamps({ ...champs, role })}
            erreur={envoye && !champs.role && 'Choisissez un rôle'}
          />
        )}
        {erreur && (
          <p className={styles.erreur} role="alert">
            {erreur}
          </p>
        )}
        <div className={styles.pied}>
          {!creation && !moi && utilisateur.actif ? (
            <button type="button" className={styles.lienDanger} onClick={onDesactiver}>
              Désactiver le compte
            </button>
          ) : (
            <span />
          )}
          <div className={styles.boutons}>
            <Button variante="secondaire" onClick={onFermer}>
              Annuler
            </Button>
            <Button type="submit" chargement={enCours && 'Enregistrement…'}>
              Enregistrer
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

// Texte de la fiche 12, accordé au nombre de tickets ouverts dont la personne est le demandeur
function phraseTickets(nombre) {
  if (nombre === 0) return '';
  if (nombre === 1) return ' Son ticket ouvert reste visible et suivi par le support.';
  return ` Ses ${nombre} tickets ouverts restent visibles et suivis par le support.`;
}

/** Confirmation destructive « Désactiver le compte de Léa Martin ? » */
export function FenetreDesactivation({ ouverte, utilisateur, onFermer, onConfirmer }) {
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState(null);

  async function confirmer() {
    setEnCours(true);
    setErreur(null);
    try {
      await onConfirmer();
    } catch (err) {
      setErreur(err.message);
      setEnCours(false);
    }
  }

  return (
    <Modal
      ouverte={ouverte}
      titre={`Désactiver le compte de ${nomComplet(utilisateur)} ?`}
      onFermer={onFermer}
      actions={
        <>
          <Button variante="secondaire" onClick={onFermer}>
            Annuler
          </Button>
          <Button variante="danger" chargement={enCours && 'Désactivation…'} onClick={confirmer}>
            Désactiver le compte
          </Button>
        </>
      }
    >
      <p>
        {nomComplet(utilisateur)} ne pourra plus se connecter.
        {phraseTickets(utilisateur.ticketsOuverts)} Vous pourrez réactiver le compte.
      </p>
      {erreur && (
        <p className={styles.erreur} role="alert">
          {erreur}
        </p>
      )}
    </Modal>
  );
}
