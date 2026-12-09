import { Clock, ListOrdered } from 'lucide-react';
import { useEffect, useState } from 'react';
import { appelerApi } from '../api.js';
import { TRAIT_ICONE } from '../styles/icones.js';
import { socket } from '../tempsReel/socket.js';
import { formaterDureeMoyenne } from '../utils/dates.js';
import { Skeleton } from './Etats.jsx';
import styles from './SuiviFile.module.css';

// Position dans la file et estimation de prise en charge (VIGIE-41, cadrage 9.8), affichées dans la
// frise « Où en est ma demande ? » d'un ticket NOUVEAU.

// « Vous êtes 4e ». Pour la première place, une tournure sans accord (« 1er » ou « 1re » obligerait
// à choisir un genre, cadrage 9.11 : formulations neutres).
function textePosition(position) {
  if (position === 1) return 'Votre demande est la prochaine dans la file du support.';
  return `Vous êtes ${position}e dans la file du support.`;
}

// « habituellement entre 1 h et 2 h 30 », en heures ouvrées comme le SLA
function texteEstimation({ minMinutes, maxMinutes }, minutesParJour) {
  const min = formaterDureeMoyenne(minMinutes, minutesParJour);
  const max = formaterDureeMoyenne(maxMinutes, minutesParJour);
  if (min === max) return `Prise en charge habituellement en ${min} environ.`;
  return `Prise en charge habituellement entre ${min} et ${max}.`;
}

/**
 * Affichage seul (sans appel à l'API), pour la fiche et pour /styleguide.
 *
 * @param suivi      réponse de GET /api/tickets/:id/suivi : { position, estimation, minutesParJour }
 * @param chargement squelettes pendant le premier chargement
 * @param erreur     message discret : le reste de la fiche reste utilisable
 */
export function PositionFile({ suivi, chargement = false, erreur = false }) {
  if (chargement) {
    return (
      <div className={styles.bloc} aria-busy="true" aria-label="Chargement de la position">
        <Skeleton largeur={260} hauteur={14} />
        <Skeleton largeur={320} hauteur={14} />
      </div>
    );
  }
  if (erreur) {
    return <p className={styles.erreur}>Position dans la file indisponible pour le moment.</p>;
  }
  // Ticket déjà pris en charge : plus rien à afficher, la frise a avancé
  if (!suivi?.position) return null;
  return (
    // aria-live : la position change en direct, un lecteur d'écran l'annonce sans couper la lecture
    <div className={styles.bloc} aria-live="polite">
      <p className={styles.ligne}>
        <ListOrdered size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
        <span className={`${styles.position} chiffres`}>{textePosition(suivi.position)}</span>
      </p>
      {/* Moins de 10 tickets comparables : aucune estimation (cadrage 9.8) */}
      {suivi.estimation && (
        <p className={styles.ligne}>
          <Clock size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
          <span>
            <span className="chiffres">
              {texteEstimation(suivi.estimation, suivi.minutesParJour)}
            </span>
            <span className={styles.note}>
              Estimation en heures ouvrées, pas un engagement : seule l’échéance de résolution
              engage le support.
            </span>
          </span>
        </p>
      )}
    </div>
  );
}

/**
 * Charge le suivi d'un ticket NOUVEAU et le tient à jour en direct : à chaque `file:modifiee` (sans
 * données), on rappelle l'API, qui reste la source de vérité (cadrage §5). Rien pour un autre statut.
 *
 * @param ticket ticket de la fiche (_id, statut, prioriteFinale)
 */
export function SuiviFile({ ticket }) {
  const enFile = ticket.statut === 'NOUVEAU';
  // { cle, suivi, erreur } : la réponse est gardée avec le ticket et la priorité qui l'ont produite,
  // pour ne jamais afficher la position d'avant une requalification
  const cle = `${ticket._id}-${ticket.prioriteFinale}`;
  const [etat, setEtat] = useState(null);

  useEffect(() => {
    if (!enFile) return undefined;
    let actif = true;
    let numero = 0;
    // Deux rechargements rapprochés : seule la réponse du dernier compte
    const recharger = () => {
      const appel = ++numero;
      appelerApi(`/tickets/${ticket._id}/suivi`)
        .then((suivi) => actif && appel === numero && setEtat({ cle, suivi, erreur: false }))
        .catch(() => actif && appel === numero && setEtat({ cle, suivi: null, erreur: true }));
    };
    recharger();
    socket.on('file:modifiee', recharger);
    // Après une coupure, des changements ont pu être manqués
    socket.on('connect', recharger);
    return () => {
      actif = false;
      socket.off('file:modifiee', recharger);
      socket.off('connect', recharger);
    };
  }, [enFile, ticket._id, cle]);

  if (!enFile) return null;
  const aJour = etat?.cle === cle ? etat : null;
  return <PositionFile suivi={aJour?.suivi} chargement={!aJour} erreur={aJour?.erreur} />;
}
