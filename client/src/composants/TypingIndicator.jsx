import { Avatar } from './Avatar.jsx';
import styles from './TypingIndicator.module.css';

// « Mamadou Koné est en train d’écrire… » (VIGIE-13, fiches 05 / 06, capture composants-03-echanges) :
// avatar 32, trois points qui s'allument tour à tour, puis le texte. Éphémère : rien en base.

/**
 * @param auteur { _id, prenom, nom } : la personne qui écrit
 */
export function TypingIndicator({ auteur }) {
  const nom = [auteur?.prenom, auteur?.nom].filter(Boolean).join(' ') || 'Quelqu’un';
  return (
    // Texte lu par la région aria-live d'EchangesTicket : ici, seulement visuel
    <div className={styles.indicateur} aria-hidden="true">
      <Avatar id={auteur?._id} prenom={auteur?.prenom} nom={auteur?.nom} taille={32} />
      <span className={styles.points}>
        <span />
        <span />
        <span />
      </span>
      <span className={styles.texte}>{nom} est en train d’écrire…</span>
    </div>
  );
}
