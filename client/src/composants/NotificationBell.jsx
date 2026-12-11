import { Activity, Bell, Clock, Ticket } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useNotifications } from '../notifications/NotificationsContext.jsx';
import { TRAIT_ICONE } from '../styles/icones.js';
import {
  LIBELLES_ETAT_SERVICE,
  LIBELLES_PRIORITE,
  LIBELLES_SLA,
  LIBELLES_STATUT,
  NIVEAU_SLA_PAR_ALERTE,
} from '../styles/libelles.js';
import { formaterDateHeure } from '../utils/dates.js';
import { detailSla } from '../utils/sla.js';
import styles from './NotificationBell.module.css';

// Titre affiché pour chaque type ; les autres types arriveront avec leurs stories
const TITRES = {
  NOUVEAU_TICKET: 'Nouveau ticket',
  // VIGIE-14 : un technicien a créé un ticket à votre place
  TICKET_CREE_POUR_VOUS: 'Ticket créé pour vous',
  TICKET_EN_COPIE: 'Vous êtes en copie d’un ticket',
  // VIGIE-16 : votre ticket a été rattaché à un autre, que vous suivez désormais
  TICKET_RATTACHE: 'Ticket rattaché',
  // VIGIE-30 : contestation par le demandeur, réouverture par un collègue
  TICKET_CONTESTE: 'Ticket contesté',
  CHANGEMENT_STATUT: 'Statut modifié',
  // VIGIE-21 : relance du demandeur après 3 jours sans réponse ou sans confirmation
  RELANCE: 'Relance',
};

// VIGIE-42 : un service déclaré perturbé, puis rétabli, par le support (tous les clients). Texte de
// la fiche 11 : « ERP est passé en « Perturbé » », suivi du message public du support.
const ETAT_PAR_TYPE = { SERVICE_PERTURBE: 'PERTURBE', SERVICE_RETABLI: 'OPERATIONNEL' };

// Relance : ce qui est attendu du demandeur, selon le statut actuel du ticket (textes de la fiche 05)
const DETAILS_RELANCE = {
  EN_ATTENTE_DEMANDEUR: 'Le support attend votre réponse',
  TERMINE: 'Le problème est-il résolu ?',
};

// Détail d'une ligne hors alerte SLA : ce qui est attendu (relance), le nouveau statut (changement de
// statut, VIGIE-22) ou, par défaut, la priorité du ticket
function detailLigne(type, ticket) {
  if (type === 'RELANCE') return DETAILS_RELANCE[ticket?.statut];
  if (type === 'CHANGEMENT_STATUT' && ticket?.statut) return LIBELLES_STATUT[ticket.statut];
  return ticket && LIBELLES_PRIORITE[ticket.prioriteFinale];
}

// Titre, icône et détail de la ligne. Une alerte SLA (VIGIE-20) reprend les mots du badge de délai
// (libelles.js) et le temps restant (« reste 34 min », « retard de 3 h »), comme la fiche 11 ;
// les autres types montrent la priorité du ticket.
function contenuLigne({ type, niveau, ticket, minutesParJour }) {
  if (type !== 'ALERTE_SLA') {
    return {
      titre: TITRES[type] ?? 'Notification',
      Icone: Ticket,
      detail: detailLigne(type, ticket),
    };
  }
  const niveauSla = NIVEAU_SLA_PAR_ALERTE[niveau];
  const duree = detailSla(ticket?.sla, minutesParJour);
  return {
    titre: LIBELLES_SLA[niveauSla] ?? 'Alerte de délai',
    Icone: Clock,
    // En retard : « de 3 h » devient « retard de 3 h » ; le ticket a pu être clos depuis (pas de durée)
    detail: duree && (ticket.sla.niveau === 'EN_RETARD' ? `retard ${duree}` : duree),
  };
}

// Ligne d'un changement d'état de service : pas de ticket, le service en gras puis le message
function TexteEtatService({ type, service, message }) {
  return (
    <>
      <strong>{service?.nom}</strong> est passé en « {LIBELLES_ETAT_SERVICE[ETAT_PAR_TYPE[type]]} »
      {message && ` · ${message}`}
    </>
  );
}

function Ligne({ notification, onOuvrir }) {
  const { ticket } = notification;
  const etatService = Boolean(ETAT_PAR_TYPE[notification.type]);
  const { titre, Icone, detail } = etatService ? { Icone: Activity } : contenuLigne(notification);
  return (
    <li>
      <button
        type="button"
        className={`${styles.ligne} ${notification.lu ? '' : styles.nonLue}`}
        onClick={() => onOuvrir(notification)}
      >
        <span className={styles.point} aria-hidden="true" />
        <Icone size={18} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
        <span className={styles.texte}>
          {etatService ? <TexteEtatService {...notification} /> : <strong>{titre}</strong>}
          {ticket && (
            <>
              {' '}
              {ticket.reference} · {ticket.titre}
              {detail && ` · ${detail}`}
            </>
          )}
          {!notification.lu && <span className="visuellement-cache"> (non lue)</span>}
          <span className={`${styles.date} chiffres`}>{formaterDateHeure(notification.date)}</span>
        </span>
      </button>
    </li>
  );
}

/**
 * Cloche de l'en-tête et panneau des notifications (docs/ecrans/11-notifications.md).
 * Badge Pétrole, jamais rouge, plafonné à « 99+ ». Un clic sur une notification la marque lue
 * et ouvre le ticket (ou « État des services » pour un service perturbé ou rétabli). Filtres par type et page « toutes les notifications » : plus tard.
 */
export function NotificationBell() {
  const { notifications, nonLues, marquerLue, toutMarquerLu } = useNotifications();
  const navigate = useNavigate();
  const [ouvert, setOuvert] = useState(false);
  const [onglet, setOnglet] = useState('nonLues');
  const refConteneur = useRef(null);

  // Fermeture au clic en dehors et avec Échap
  useEffect(() => {
    if (!ouvert) return;
    const fermerSiDehors = (event) => {
      if (!refConteneur.current?.contains(event.target)) setOuvert(false);
    };
    const fermerAvecEchap = (event) => event.key === 'Escape' && setOuvert(false);
    document.addEventListener('mousedown', fermerSiDehors);
    document.addEventListener('keydown', fermerAvecEchap);
    return () => {
      document.removeEventListener('mousedown', fermerSiDehors);
      document.removeEventListener('keydown', fermerAvecEchap);
    };
  }, [ouvert]);

  const affichees =
    onglet === 'nonLues' ? notifications.filter((notification) => !notification.lu) : notifications;

  async function ouvrir(notification) {
    setOuvert(false);
    if (!notification.lu) await marquerLue(notification._id).catch(() => {});
    if (notification.ticket) navigate(`/tickets/${notification.ticket._id}`);
    else if (notification.service) navigate('/services');
  }

  return (
    <div className={styles.conteneur} ref={refConteneur}>
      <button
        type="button"
        className={`${styles.cloche} ${ouvert ? styles.ouverte : ''}`}
        aria-label={nonLues ? `Notifications, ${nonLues} non lues` : 'Notifications'}
        aria-expanded={ouvert}
        onClick={() => setOuvert(!ouvert)}
      >
        <Bell size={20} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
        {nonLues > 0 && (
          <span className={`${styles.badge} chiffres`} aria-hidden="true">
            {nonLues > 99 ? '99+' : nonLues}
          </span>
        )}
      </button>

      {ouvert && (
        <section className={styles.panneau} aria-label="Notifications">
          <div className={styles.entete}>
            <h2 className={styles.titre}>Notifications</h2>
            {nonLues > 0 && (
              <button type="button" className={styles.lien} onClick={toutMarquerLu}>
                Tout marquer comme lu
              </button>
            )}
          </div>
          <div className={styles.onglets} role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={onglet === 'nonLues'}
              className={styles.onglet}
              onClick={() => setOnglet('nonLues')}
            >
              Non lues
              {nonLues > 0 && <span className={`${styles.compteur} chiffres`}>{nonLues}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={onglet === 'toutes'}
              className={styles.onglet}
              onClick={() => setOnglet('toutes')}
            >
              Toutes
            </button>
          </div>
          {affichees.length ? (
            <ul className={styles.liste}>
              {affichees.map((notification) => (
                <Ligne key={notification._id} notification={notification} onOuvrir={ouvrir} />
              ))}
            </ul>
          ) : (
            <div className={styles.vide}>
              <Bell size={28} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
              <p className={styles.videTitre}>Vous êtes à jour</p>
              <p className={styles.videTexte}>Aucune notification non lue.</p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
