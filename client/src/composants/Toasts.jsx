import { Activity, CircleAlert, CircleCheck, Ticket, X } from 'lucide-react';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { useNotifications } from '../notifications/NotificationsContext.jsx';
import { TRAIT_ICONE } from '../styles/icones.js';
import { LIBELLES_PRIORITE } from '../styles/libelles.js';
import styles from './Toasts.module.css';

// Durée d'affichage (docs/ecrans/composants.md, Toast) ; un ticket Critique reste jusqu'à une action
const DUREE = 6000;

// Toast temps réel « Nouveau ticket » (fiche 07). Décision du 20/11 : le toast informe, il ne sert
// pas à agir. Il ouvre seulement le ticket ; la prise en charge se fait depuis la fiche, où l'on
// voit l'état réel du ticket (le toast, lui, ne sait pas s'il a déjà été pris).
function ToastNouveauTicket({ notification }) {
  const { fermerToast, marquerLue } = useNotifications();
  const navigate = useNavigate();
  const { ticket } = notification;
  const critique = ticket.prioriteFinale === 'CRITIQUE';

  useEffect(() => {
    if (critique) return;
    const minuterie = setTimeout(() => fermerToast(notification._id), DUREE);
    return () => clearTimeout(minuterie);
  }, [critique, fermerToast, notification._id]);

  function ouvrir() {
    marquerLue(notification._id).catch(() => {});
    fermerToast(notification._id);
    navigate(`/tickets/${ticket._id}`);
  }

  // Décision du 20/11 : pas de bouton, tout le toast ouvre le ticket (comme les lignes de
  // « À traiter »). Pour le clavier et les lecteurs d'écran, le titre est un vrai bouton.
  return (
    <div className={styles.toast} role={critique ? 'alert' : 'status'} onClick={ouvrir}>
      <Ticket className={styles.icone} size={22} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
      <div className={styles.corps}>
        <span className={styles.direct}>
          <span className={styles.point} aria-hidden="true" />
          En direct · à l’instant
        </span>
        <button type="button" className={styles.titre}>
          {notification.type === 'TICKET_CREE_POUR_VOUS'
            ? 'Ticket créé pour vous'
            : `Nouveau ticket · ${LIBELLES_PRIORITE[ticket.prioriteFinale]} · ${ticket.service?.nom}`}
        </button>
        <span className={`${styles.texte} chiffres`}>
          {ticket.reference} · {ticket.titre}
        </span>
      </div>
      <button
        type="button"
        className={styles.fermer}
        aria-label="Fermer"
        onClick={(event) => {
          // La croix ferme seulement : elle ne doit pas ouvrir le ticket
          event.stopPropagation();
          fermerToast(notification._id);
        }}
      >
        <X size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
      </button>
    </div>
  );
}

// Toast « Panne probable » (VIGIE-42, décision du 10/12), support seulement : une rafale de tickets
// sur un même service. Il reste jusqu'à une action, comme un ticket Critique, et ouvre « À traiter »,
// où le bandeau de l'alerte mène à « État des services » pour confirmer la panne.
function ToastPanne({ toast }) {
  const { fermerToast } = useNotifications();
  const navigate = useNavigate();
  const { panne } = toast;

  function ouvrir() {
    fermerToast(toast._id);
    navigate('/ma-file');
  }

  return (
    <div className={styles.toast} role="alert" onClick={ouvrir}>
      <Activity className={styles.icone} size={22} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
      <div className={styles.corps}>
        <span className={styles.direct}>
          <span className={styles.point} aria-hidden="true" />
          En direct · à l’instant
        </span>
        <button type="button" className={styles.titre}>
          Panne probable · {panne.service.nom}
        </button>
        <span className={`${styles.texte} chiffres`}>
          {panne.tickets} tickets en {panne.fenetreMinutes} min
        </span>
      </div>
      <button
        type="button"
        className={styles.fermer}
        aria-label="Fermer"
        onClick={(event) => {
          event.stopPropagation();
          fermerToast(toast._id);
        }}
      >
        <X size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
      </button>
    </div>
  );
}

// Toast de confirmation d'une action (« Service VPN enregistré. », VIGIE-60) : il se ferme seul,
// une erreur reste affichée jusqu'à ce qu'on la ferme (le temps de la lire). Icône et couleur
// accompagnent le texte : l'information ne passe pas par la couleur seule.
function ToastMessage({ toast }) {
  const { fermerToast } = useNotifications();
  useEffect(() => {
    if (toast.erreur) return;
    const minuterie = setTimeout(() => fermerToast(toast._id), DUREE);
    return () => clearTimeout(minuterie);
  }, [toast.erreur, toast._id, fermerToast]);
  const Icone = toast.erreur ? CircleAlert : CircleCheck;
  return (
    <div className={`${styles.toast} ${styles.message}`} role={toast.erreur ? 'alert' : 'status'}>
      <Icone
        className={toast.erreur ? styles.iconeErreur : styles.iconeSucces}
        size={22}
        strokeWidth={TRAIT_ICONE}
        aria-hidden="true"
      />
      <span className={styles.texteMessage}>{toast.message}</span>
      <button
        type="button"
        className={styles.fermer}
        aria-label="Fermer"
        onClick={() => fermerToast(toast._id)}
      >
        <X size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Pile de toasts en haut à droite (3 au plus), au-dessus de toutes les pages connectées */
export function Toasts() {
  const { toasts } = useNotifications();
  return (
    <div className={styles.pile} aria-live="polite">
      {toasts.map((toast) => {
        if (toast.type === 'PANNE_PROBABLE') return <ToastPanne key={toast._id} toast={toast} />;
        if (toast.type === 'MESSAGE') return <ToastMessage key={toast._id} toast={toast} />;
        return <ToastNouveauTicket key={toast._id} notification={toast} />;
      })}
    </div>
  );
}
