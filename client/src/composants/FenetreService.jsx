import { useState } from 'react';
import { LIBELLES_DOMAINE, LIBELLES_STATUT } from '../styles/libelles.js';
import { Button } from './Button.jsx';
import { Select, TextField } from './Champs.jsx';
import { Modal } from './Modal.jsx';
import styles from './FenetreService.module.css';

// Fenêtre « Ajouter un service » / « Modifier VPN » de l'écran Services (VIGIE-60, fiche 12).
// Les règles (nom unique, service « Autre », gestionnaire actif) sont vérifiées par l'API : on
// affiche son message tel quel, et on évite seulement de proposer ce qu'elle refuserait.

// « À qualifier » est réservé au service « Autre » (cadrage) : il n'est jamais proposé ici
const OPTIONS_DOMAINE = Object.entries(LIBELLES_DOMAINE).filter(
  ([valeur]) => valeur !== 'A_QUALIFIER',
);

const nomComplet = (personne) => `${personne.prenom} ${personne.nom}`;

/**
 * @param service       service à modifier, ou null pour « Ajouter un service »
 * @param gestionnaires GESTIONNAIRE actifs (GET /tickets/gestionnaires), seuls choix de responsable
 * @param onValider     (champs) => promesse ; rejetée avec le message de l'API
 */
export function FenetreService({ ouverte, service, gestionnaires, onFermer, onValider }) {
  const creation = !service;
  // Seul le service « Autre » a le domaine À qualifier : il garde son nom et son domaine
  const autre = service?.domaine === 'A_QUALIFIER';
  // Un responsable désactivé depuis ne reçoit plus de ticket : la liste affiche alors « Aucun »
  const responsableInitial = gestionnaires.some((g) => g._id === service?.technicienResponsable)
    ? service.technicienResponsable
    : '';
  const initial = {
    nom: service?.nom ?? '',
    domaine: service?.domaine ?? '',
    technicienResponsable: responsableInitial,
  };
  const [champs, setChamps] = useState(initial);
  const [envoye, setEnvoye] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState(null);

  const modifier = (cle) => (event) => setChamps({ ...champs, [cle]: event.target.value });

  async function enregistrer(event) {
    event.preventDefault();
    setEnvoye(true);
    if (!champs.nom.trim() || !champs.domaine) return;

    // On n'envoie que ce qui a changé : « Autre » n'envoie jamais son nom ni son domaine.
    // « Aucun » devient null, la valeur que l'API attend pour retirer le responsable.
    const corps = {};
    for (const cle of Object.keys(champs)) {
      if (creation || champs[cle] !== initial[cle]) corps[cle] = champs[cle];
    }
    if ('technicienResponsable' in corps) {
      corps.technicienResponsable = corps.technicienResponsable || null;
    }
    if (!Object.keys(corps).length) {
      onFermer();
      return;
    }

    setEnCours(true);
    setErreur(null);
    try {
      await onValider(corps);
    } catch (err) {
      setErreur(err.message);
      setEnCours(false);
    }
  }

  return (
    <Modal
      ouverte={ouverte}
      titre={creation ? 'Ajouter un service' : `Modifier ${service.nom}`}
      onFermer={onFermer}
    >
      <form className={styles.formulaire} onSubmit={enregistrer} noValidate>
        <TextField
          libelle="Nom"
          obligatoire
          value={champs.nom}
          onChange={modifier('nom')}
          maxLength={60}
          autoComplete="off"
          disabled={autre}
          erreur={envoye && !champs.nom.trim() && 'Champ obligatoire'}
        />
        {autre ? (
          <p className={styles.note}>
            Domaine : {LIBELLES_DOMAINE.A_QUALIFIER}. Ce service garde son nom et son domaine : ses
            tickets sont qualifiés par le support.
          </p>
        ) : (
          <Select
            libelle="Domaine"
            obligatoire
            value={champs.domaine}
            onChange={modifier('domaine')}
            erreur={envoye && !champs.domaine && 'Choisissez un domaine'}
          >
            <option value="" disabled>
              Choisissez un domaine
            </option>
            {OPTIONS_DOMAINE.map(([valeur, libelle]) => (
              <option key={valeur} value={valeur}>
                {libelle}
              </option>
            ))}
          </Select>
        )}
        <Select
          libelle="Technicien responsable"
          value={champs.technicienResponsable}
          onChange={modifier('technicienResponsable')}
          aide={`Les nouveaux tickets du service lui sont attribués automatiquement et restent « ${LIBELLES_STATUT.NOUVEAU} ».`}
        >
          <option value="">Aucun</option>
          {gestionnaires.map((gestionnaire) => (
            <option key={gestionnaire._id} value={gestionnaire._id}>
              {nomComplet(gestionnaire)}
            </option>
          ))}
        </Select>
        {erreur && (
          <p className={styles.erreur} role="alert">
            {erreur}
          </p>
        )}
        <div className={styles.pied}>
          <Button variante="secondaire" onClick={onFermer}>
            Annuler
          </Button>
          <Button type="submit" chargement={enCours && 'Enregistrement…'}>
            Enregistrer
          </Button>
        </div>
      </form>
    </Modal>
  );
}
