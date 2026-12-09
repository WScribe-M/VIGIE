import { Eye } from 'lucide-react';
import { Avatar } from './Avatar.jsx';
import styles from './PresenceAvatars.module.css';
import { TRAIT_ICONE } from '../styles/icones.js';

// PrÃ©sence VIGIE-17 : liste des AUTRES gestionnaires/administrateurs, jamais des clients.
function textePresence(personnes) {
  const noms = personnes.map((p) => [p.prenom, p.nom].filter(Boolean).join(' '));
  if (noms.length === 1) return noms[0] + ' consulte aussi ce ticket';
  if (noms.length === 2) return noms[0] + ' et ' + noms[1] + ' consultent aussi ce ticket';
  return noms[0] + ' et ' + (noms.length - 1) + ' autres consultent aussi ce ticket';
}

export function PresenceAvatars({ personnes = [] }) {
  if (!personnes.length) return null;
  return (
    <div className={styles.presence} aria-label={textePresence(personnes)}>
      <div className={styles.avatars} aria-hidden="true">
        {personnes.slice(0, 3).map((personne) => (
          <span className={styles.avatar} key={personne.id}>
            <Avatar id={personne.id} prenom={personne.prenom} nom={personne.nom} taille={32} />
          </span>
        ))}
      </div>
      <Eye size={15} strokeWidth={TRAIT_ICONE} className={styles.icone} aria-hidden="true" />
      <span className={styles.texte}>{textePresence(personnes)}</span>
    </div>
  );
}
