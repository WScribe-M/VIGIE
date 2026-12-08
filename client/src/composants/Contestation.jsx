import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { TRAIT_ICONE } from '../styles/icones.js';
import { formaterJourMois } from '../utils/dates.js';
import { Button } from './Button.jsx';
import { TextArea } from './Champs.jsx';
import styles from './Contestation.module.css';

// Contestation d'un ticket terminé par son demandeur (VIGIE-30) : fiche 05, variante « Terminé », et
// parcours 3. « Confirmer la résolution » et la satisfaction arriveront avec VIGIE-25.

// Mêmes règles que le serveur (statutService), vérifiées ici pour répondre tout de suite ; le
// serveur reste celui qui décide
export const MOTIF_MIN = 10;
const MOTIF_MAX = 500;
const ICONE = { strokeWidth: TRAIT_ICONE, 'aria-hidden': true };

const nomComplet = (personne) => (personne ? `${personne.prenom} ${personne.nom}` : '');

/**
 * Carte « Le problème est-il résolu ? » d'un ticket terminé, vue par son demandeur.
 * @param ticket    fiche renvoyée par GET /api/tickets/:id (contestation, resolution, technicien)
 * @param onRouvrir (motif) => Promise<boolean> : appelle l'API, vrai si le ticket a été rouvert
 * @param enCours   vrai pendant l'appel
 * @param erreur    message d'erreur renvoyé par l'API
 */
export function CarteContestation({ ticket, onRouvrir, enCours, erreur }) {
  const [ouverte, setOuverte] = useState(false);
  const [motif, setMotif] = useState('');
  const [erreurMotif, setErreurMotif] = useState(null);

  const { possible, jusquau } = ticket.contestation ?? {};
  const auteur = nomComplet(ticket.resolution?.auteur) || 'Le support';
  const solution = ticket.resolution?.solution;

  async function confirmer(event) {
    event.preventDefault();
    const propre = motif.trim();
    if (!propre) return setErreurMotif('Le motif est obligatoire pour rouvrir le ticket.');
    if (propre.length < MOTIF_MIN) {
      return setErreurMotif(
        `Indiquez ce qui ne fonctionne toujours pas (${MOTIF_MIN} caractères minimum).`,
      );
    }
    setErreurMotif(null);
    await onRouvrir(propre);
  }

  function annuler() {
    setOuverte(false);
    setMotif('');
    setErreurMotif(null);
  }

  return (
    <section className={styles.carte} aria-labelledby="titre-contestation">
      <h2 id="titre-contestation" className={styles.titre}>
        Le problème est-il résolu ?
      </h2>
      <p className={styles.message}>
        {solution ? `${auteur} a clos le ticket : « ${solution} »` : `${auteur} a clos le ticket.`}{' '}
        {possible
          ? `Vous pouvez contester jusqu’au ${formaterJourMois(jusquau)}.`
          : // Le délai de 15 jours est passé : le ticket n'est pas verrouillé, mais le client
            // crée un nouveau ticket (cadrage 3.1)
            'Le délai de contestation est dépassé : si le problème revient, créez un nouveau ticket.'}
      </p>

      {possible && !ouverte && (
        <div className={styles.actions}>
          <Button variante="secondaire" onClick={() => setOuverte(true)}>
            Contester
          </Button>
        </div>
      )}

      {possible && ouverte && (
        <form className={styles.formulaire} onSubmit={confirmer} noValidate>
          <TextArea
            libelle="Motif de la contestation"
            obligatoire
            maxLength={MOTIF_MAX}
            placeholder="Que se passe-t-il encore ?"
            value={motif}
            onChange={(event) => {
              setMotif(event.target.value);
              setErreurMotif(null);
            }}
            erreur={erreurMotif ?? erreur}
            autoFocus
          />
          <div className={styles.actions}>
            <Button variante="secondaire" onClick={annuler} disabled={enCours}>
              Annuler
            </Button>
            <Button type="submit" chargement={enCours && 'Réouverture…'}>
              Rouvrir le ticket
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

/**
 * Encart affiché au demandeur juste après sa contestation (parcours 3, étape 4).
 * @param technicien technicien du ticket ({ prenom, nom }), prévenu par le serveur
 */
export function EncartRouvert({ technicien }) {
  const qui = nomComplet(technicien) || 'Le technicien';
  return (
    <p className={styles.rouvert} role="status">
      <RotateCcw size={20} {...ICONE} />
      <span>
        <strong>Ticket rouvert.</strong> {qui} est prévenu et le délai repart. Votre motif a été
        ajouté aux échanges.
      </span>
    </p>
  );
}
