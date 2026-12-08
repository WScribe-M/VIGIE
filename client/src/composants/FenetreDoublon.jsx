import { useEffect, useState } from 'react';
import { appelerApi } from '../api.js';
import { LIBELLES_STATUT } from '../styles/libelles.js';
import { Button } from './Button.jsx';
import { TextField } from './Champs.jsx';
import { Skeleton } from './Etats.jsx';
import { Modal } from './Modal.jsx';
import styles from './FenetreDoublon.module.css';

// Fenêtre « Marquer comme doublon » (VIGIE-16, fiche 06 et capture 06-marquer-comme-doublon).
// Le gestionnaire choisit le ticket principal parmi les tickets ouverts proposés par le serveur :
// au départ ceux dont le titre ressemble à celui du ticket, puis selon sa saisie (mots ou numéro).

const ATTENTE_SAISIE_MS = 300;
const nomComplet = (personne) => (personne ? `${personne.prenom} ${personne.nom}` : '');

// « En cours · Mamadou Koné · 9 concernés » ; « non assigné » sans technicien (capture)
function metaPrincipal(principal) {
  return [
    LIBELLES_STATUT[principal.statut],
    nomComplet(principal.technicien) || 'non assigné',
    `${principal.concernes} concerné${principal.concernes > 1 ? 's' : ''}`,
  ].join(' · ');
}

/**
 * @param ticket    ticket à marquer ({ _id, reference })
 * @param ouverte   fenêtre affichée
 * @param onFermer  « Annuler » ou Échap
 * @param onValider (principal) => appel de l'API par la fiche
 * @param enCours   vrai pendant le rattachement
 * @param erreur    message d'erreur de l'API
 */
export function FenetreDoublon({ ticket, ouverte, onFermer, onValider, enCours, erreur }) {
  const [recherche, setRecherche] = useState('');
  const [principaux, setPrincipaux] = useState(null); // null : chargement
  const [erreurRecherche, setErreurRecherche] = useState(null);
  // Le choix survit à une nouvelle recherche : chercher pour comparer ne le fait pas perdre. Il
  // n'est affiché que dans le bouton (« Rattacher à VIG-0024 ») tant qu'il n'est pas dans la liste.
  const [choisi, setChoisi] = useState(null);

  // Recherche relancée 300 ms après la dernière frappe ; une réponse dépassée est ignorée
  useEffect(() => {
    if (!ouverte) return undefined;
    let actuelle = true;
    const minuteur = setTimeout(() => {
      const q = recherche.trim();
      appelerApi(`/tickets/${ticket._id}/principaux${q ? `?q=${encodeURIComponent(q)}` : ''}`)
        .then((liste) => {
          if (!actuelle) return;
          setPrincipaux(liste);
          setErreurRecherche(null);
        })
        .catch(() => actuelle && setErreurRecherche('Recherche impossible. Réessayez.'));
    }, ATTENTE_SAISIE_MS);
    return () => {
      actuelle = false;
      clearTimeout(minuteur);
    };
  }, [ouverte, recherche, ticket._id]);

  function fermer() {
    setRecherche('');
    setPrincipaux(null);
    setChoisi(null);
    onFermer();
  }

  let resultats;
  if (erreurRecherche) {
    resultats = <p className={styles.message}>{erreurRecherche}</p>;
  } else if (!principaux) {
    resultats = (
      <div aria-busy="true" aria-label="Recherche des tickets" className={styles.options}>
        <Skeleton hauteur={56} />
        <Skeleton hauteur={56} />
      </div>
    );
  } else if (!principaux.length) {
    resultats = (
      <p className={styles.message}>
        Aucun ticket ouvert ne correspond. Cherchez par mots du titre ou par numéro.
      </p>
    );
  } else {
    resultats = (
      <div role="radiogroup" aria-label="Ticket principal" className={styles.options}>
        {principaux.map((principal) => (
          <label
            key={principal._id}
            className={`${styles.option} ${choisi?._id === principal._id ? styles.choisie : ''}`}
          >
            <input
              type="radio"
              name="ticket-principal"
              className={styles.radio}
              checked={choisi?._id === principal._id}
              onChange={() => setChoisi(principal)}
            />
            <span className={styles.textes}>
              <span className={styles.titre}>
                {principal.reference} · {principal.titre}
              </span>
              <span className={`${styles.meta} chiffres`}>{metaPrincipal(principal)}</span>
            </span>
          </label>
        ))}
      </div>
    );
  }

  return (
    <Modal
      ouverte={ouverte}
      titre={`Marquer ${ticket.reference} comme doublon`}
      onFermer={fermer}
      actions={
        <>
          <Button variante="secondaire" onClick={fermer}>
            Annuler
          </Button>
          <Button
            disabled={!choisi}
            chargement={enCours && 'Rattachement…'}
            onClick={() => onValider(choisi)}
          >
            {choisi ? `Rattacher à ${choisi.reference}` : 'Rattacher'}
          </Button>
        </>
      }
    >
      <p>Le ticket sera abandonné et son demandeur rejoindra le ticket principal.</p>
      <TextField
        libelle="Ticket principal"
        obligatoire
        type="search"
        placeholder="Mots du titre ou numéro (VIG-0024)"
        value={recherche}
        onChange={(event) => setRecherche(event.target.value)}
        maxLength={120}
      />
      {resultats}
      {erreur && <p className={styles.erreur}>{erreur}</p>}
    </Modal>
  );
}
