import { Activity, Check, Users } from 'lucide-react';
import { Link } from 'react-router';
import { TRAIT_ICONE } from '../styles/icones.js';
import { formaterDepuisEtat } from '../utils/dates.js';
import { Button } from './Button.jsx';
import { EtatServiceBadge } from './EtatServiceBadge.jsx';
import styles from './BandeauPerturbation.module.css';

// Bandeau « Perturbation en cours » du formulaire de création (VIGIE-42, fiche 03, cadrage 9.8).
// Il n'apparaît que pour un service déclaré perturbé par le support, jamais sur une simple rafale.
// Il ne montre que le service, l'heure, le nombre de personnes concernées et le message public du
// support : ni titre, ni description, ni demandeur. Il ne bloque pas : le client peut continuer sa déclaration.
// Même allure que le panneau de doublons (DuplicatePanel). Composant d'affichage : la page fait le
// rattachement, par la route de VIGIE-15 (POST /tickets/:id/suiveurs).

const personnes = (nombre) =>
  nombre > 1 ? `${nombre} personnes concernées` : '1 personne concernée';

/**
 * @param service      ligne de GET /services/etat : { nom, message, depuis, ticketSuivi : { concernes } }
 * @param rejoint      réponse du rattachement ({ _id, reference, concernes }) une fois rejoint
 * @param rattachement { enCours, erreur } : « Je suis aussi concerné » en cours ou refusé
 */
export function BandeauPerturbation({ service, rejoint, rattachement, onRejoindre }) {
  const { ticketSuivi } = service;
  const concerne = ticketSuivi?.dejaConcerne || rejoint;

  return (
    <section className={styles.bandeau} aria-labelledby="perturbation-titre">
      <div className={styles.entete}>
        <Activity className={styles.icone} size={20} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
        <div className={styles.textes}>
          <h2 id="perturbation-titre" className={styles.titre}>
            Perturbation en cours sur {service.nom}
          </h2>
          <p className={styles.meta}>
            <EtatServiceBadge etat="PERTURBE" />
            {service.depuis && formaterDepuisEtat(service.depuis)}
            {/* Un nombre, jamais de nom (décision du 10/12, cadrage 9.8) */}
            {ticketSuivi && !rejoint && (
              <span className="chiffres"> · {personnes(ticketSuivi.concernes)}</span>
            )}
          </p>
        </div>
      </div>
      {/* Message public écrit par le support (obligatoire) */}
      <p className={styles.message}>{service.message}</p>

      {ticketSuivi &&
        (concerne ? (
          <p className={styles.concerne}>
            <Check size={15} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
            {rejoint ? (
              <span>
                Vous suivez maintenant {rejoint.reference} · {personnes(rejoint.concernes)}.{' '}
                <Link to={`/tickets/${rejoint._id}`}>Voir le ticket</Link>
              </span>
            ) : (
              'Vous êtes concerné'
            )}
          </p>
        ) : (
          <>
            <p className={styles.texte}>
              Rejoignez le signalement en cours : chaque avancée vous sera signalée.
            </p>
            <Button
              variante="secondaire"
              taille="sm"
              icone={Users}
              className={styles.bouton}
              chargement={rattachement?.enCours && 'Je suis aussi concerné'}
              onClick={onRejoindre}
            >
              Je suis aussi concerné
            </Button>
          </>
        ))}
      {rattachement?.erreur && (
        <p className={styles.erreur} role="alert">
          {rattachement.erreur}
        </p>
      )}
      <p className={styles.texte}>Ce n’est pas le même problème ? Continuez votre déclaration.</p>
    </section>
  );
}
