import { LIBELLES_ROLE } from '../styles/libelles.js';
import { formaterDateHeure, formaterHeureOuJour } from '../utils/dates.js';
import { Avatar } from './Avatar.jsx';
import styles from './CommentBubble.module.css';

// Bulle d'un échange sur un ticket (VIGIE-52, docs/ecrans/composants.md et fiches 05 / 06) :
// reçue à gauche (fond blanc, bordure Sable), envoyée à droite (Pétrole clair, « Vous »).
// La variante « Note interne » viendra avec VIGIE-47.

/**
 * @param auteur      { _id, prenom, nom, role } : la personne qui a écrit
 * @param date        date du message (ISO) : heure seule le jour même, sinon « hier, 11:02 »
 * @param texte       contenu du message
 * @param envoye      true pour un message de l'utilisateur connecté : à droite, nommé « Vous »
 * @param surbrillance true pour un message arrivé en direct (fond Pétrole clair qui s'efface)
 * @param maintenant  date de référence pour l'heure affichée (page /styleguide)
 */
export function CommentBubble({ auteur, date, texte, envoye = false, surbrillance, maintenant }) {
  // Auteur supprimé : on garde le message, sans nom ni rôle
  const nom = envoye ? 'Vous' : auteur ? `${auteur.prenom} ${auteur.nom}` : 'Utilisateur';
  const role = LIBELLES_ROLE[auteur?.role];

  return (
    <article className={`${styles.message} ${envoye ? styles.envoye : ''}`}>
      <Avatar id={auteur?._id} prenom={auteur?.prenom} nom={auteur?.nom} taille={32} />
      <div className={styles.contenu}>
        {/* En-tête de la fiche : « Mamadou Koné · Gestionnaire · 11:02 », « Vous · Client · 11:20 » */}
        <p className={styles.entete}>
          <strong>{nom}</strong>
          {role && ` · ${role}`}
          {' · '}
          <time dateTime={date} title={formaterDateHeure(date)} className="chiffres">
            {formaterHeureOuJour(date, maintenant)}
          </time>
        </p>
        <p className={`${styles.bulle} ${surbrillance ? styles.surbrillance : ''}`}>{texte}</p>
      </div>
    </article>
  );
}
