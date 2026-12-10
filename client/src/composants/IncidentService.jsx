import { Activity, ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { TRAIT_ICONE } from '../styles/icones.js';
import { formaterDepuisEtat } from '../utils/dates.js';
import styles from './IncidentService.module.css';

// Panne d'un ticket (VIGIE-42, décision du 10/12), calculée par useIncidentsServices : encart sur la
// fiche ticket du support et étiquette sur les lignes des listes. Mêmes couleurs que l'alerte
// « Panne probable » de « À traiter » ; l'icône et le texte portent l'information, pas la couleur.

const ETIQUETTES = { PANNE: 'Panne probable', PERTURBE: 'Service perturbé' };

/** Encart sous l'en-tête de la fiche ticket (fiche 06) */
export function EncartIncident({ incident }) {
  if (!incident) return null;
  return (
    <div className={styles.encart}>
      <Activity size={18} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
      {incident.type === 'PANNE' ? (
        <p className={styles.texte}>
          <strong>Panne probable sur {incident.service} :</strong>{' '}
          <span className="chiffres">
            {incident.tickets} tickets en {incident.fenetreMinutes} min{' '}
            {formaterDepuisEtat(incident.debut)}
          </span>
          . Ce ticket en fait partie.
        </p>
      ) : (
        <p className={styles.texte}>
          <strong>
            {incident.service} est perturbé{' '}
            <span className="chiffres">{formaterDepuisEtat(incident.depuis)}</span> :
          </strong>{' '}
          « {incident.message} »
        </p>
      )}
      <Link to="/services" className={styles.lien}>
        Voir l’état des services
        <ArrowRight size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
      </Link>
    </div>
  );
}

/** Étiquette sous le titre d'une ligne de « À traiter » ou de « Tous les tickets » (fiches 07, 08) */
export function EtiquetteIncident({ incident }) {
  if (!incident) return null;
  return (
    <span className={styles.etiquette}>
      <Activity size={13} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
      {ETIQUETTES[incident.type]}
    </span>
  );
}
