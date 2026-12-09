import { createElement } from 'react';
import { ICONES_ETAT_SERVICE, TRAIT_ICONE } from '../styles/icones.js';
import { LIBELLES_ETAT_SERVICE } from '../styles/libelles.js';
import styles from './EtatServiceBadge.module.css';

/**
 * État d'un service (VIGIE-42, fiches 02 et 10) : icône 15 + libellé, hauteur 26, rayon 6.
 * Opérationnel = `circle-check` vert ; Perturbé = `circle-alert` orange sur fond orange clair.
 *
 * @param etat    OPERATIONNEL | PERTURBE (constantes.js)
 * @param discret Opérationnel sans fond (carte de « Mes demandes », fiche 02) ; sur l'écran 10, il
 *                a un fond vert clair (capture 10-etat-des-services)
 */
export function EtatServiceBadge({ etat, discret = false }) {
  const classe = etat === 'PERTURBE' ? styles.perturbe : styles.operationnel;
  return (
    <span className={`${styles.badge} ${classe} ${discret ? styles.discret : ''}`}>
      {createElement(ICONES_ETAT_SERVICE[etat], {
        size: 15,
        strokeWidth: TRAIT_ICONE,
        'aria-hidden': true,
      })}
      {LIBELLES_ETAT_SERVICE[etat]}
    </span>
  );
}
