import { EyeOff } from 'lucide-react';
import { TRAIT_ICONE } from '../styles/icones.js';
import { LIBELLES_ROLE } from '../styles/libelles.js';
import { formaterDateHeure, formaterHeureOuJour } from '../utils/dates.js';
import { Avatar } from './Avatar.jsx';
import styles from './CommentBubble.module.css';

// Bulle d'un échange sur un ticket (VIGIE-52, docs/ecrans/composants.md et fiches 05 / 06) :
// reçue à gauche (fond blanc, bordure Sable), envoyée à droite (Pétrole clair, « Vous »).
// Variante « Note interne » (VIGIE-47) : fond Lin, bordure en tirets et étiquette eye-off, pour
// que le support ne la confonde jamais avec un message que le demandeur peut lire.

/**
 * @param auteur      { _id, prenom, nom, role } : la personne qui a écrit
 * @param date        date du message (ISO) : heure seule le jour même, sinon « hier, 11:02 »
 * @param texte       contenu du message
 * @param envoye      true pour un message de l'utilisateur connecté : à droite, nommé « Vous »
 * @param interne     true pour une note interne, invisible des demandeurs (VIGIE-47)
 * @param surbrillance true pour un message arrivé en direct (fond Pétrole clair qui s'efface)
 * @param maintenant  date de référence pour l'heure affichée (page /styleguide)
 */
export function CommentBubble({
  auteur,
  date,
  texte,
  envoye = false,
  interne = false,
  surbrillance,
  maintenant,
}) {
  // Auteur supprimé : on garde le message, sans nom ni rôle
  const nom = envoye ? 'Vous' : auteur ? `${auteur.prenom} ${auteur.nom}` : 'Utilisateur';
  const role = LIBELLES_ROLE[auteur?.role];
  const classes = [styles.message, envoye && styles.envoye, interne && styles.interne];

  return (
    <article className={classes.filter(Boolean).join(' ')}>
      <Avatar id={auteur?._id} prenom={auteur?.prenom} nom={auteur?.nom} taille={32} />
      <div className={styles.contenu}>
        {/* En-tête de la fiche : « Mamadou Koné · Gestionnaire · 11:02 », « Vous · Client · 11:20 »,
            suivi de « · Note interne » pour une note (capture 06) */}
        <p className={styles.entete}>
          <strong>{nom}</strong>
          {role && ` · ${role}`}
          {' · '}
          <time dateTime={date} title={formaterDateHeure(date)} className="chiffres">
            {formaterHeureOuJour(date, maintenant)}
          </time>
          {interne && (
            <>
              {' · '}
              <span className={styles.etiquette}>
                <EyeOff size={13} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
                Note interne
              </span>
            </>
          )}
        </p>
        <p className={`${styles.bulle} ${surbrillance ? styles.surbrillance : ''}`}>{texte}</p>
      </div>
    </article>
  );
}
