import {
  Calendar,
  CalendarCheck,
  Check,
  CircleAlert,
  Clock,
  Flag,
  GitMerge,
  History,
  Layers,
  Monitor,
  PenLine,
  RotateCcw,
  Send,
  SquareArrowOutUpRight,
  Ticket,
  User,
  UserRound,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { appelerApi } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { MENU_PAR_ROLE } from '../auth/roles.js';
import { Avatar } from '../composants/Avatar.jsx';
import { Button } from '../composants/Button.jsx';
import { Select, TextArea } from '../composants/Champs.jsx';
import { CarteContestation, EncartRouvert } from '../composants/Contestation.jsx';
import { EchangesTicket } from '../composants/EchangesTicket.jsx';
import { EmptyState, ErrorState, Skeleton } from '../composants/Etats.jsx';
import { FenetreDoublon } from '../composants/FenetreDoublon.jsx';
import { MenuStatut } from '../composants/MenuStatut.jsx';
import { Modal } from '../composants/Modal.jsx';
import { PageHeader } from '../composants/PageHeader.jsx';
import { PiecesJointesTicket } from '../composants/PiecesJointesTicket.jsx';
import { PriorityBadge } from '../composants/PriorityBadge.jsx';
import { ProgressTracker } from '../composants/ProgressTracker.jsx';
import { StatusBadge } from '../composants/StatusBadge.jsx';
import { SuiviFile } from '../composants/SuiviFile.jsx';
import { ICONES_CANAL, IconeService, TRAIT_ICONE } from '../styles/icones.js';
import { LIBELLES_CANAL, LIBELLES_DOMAINE, LIBELLES_PRIORITE } from '../styles/libelles.js';
import { socket } from '../tempsReel/socket.js';
import { useEcritureEnDirect } from '../tempsReel/useEcritureEnDirect.js';
import { formaterDateHeure, formaterEcheance, formaterJourMois } from '../utils/dates.js';
import styles from './FicheTicket.module.css';

// Fiche d'un ticket (VIGIE-7) : docs/ecrans/05-fiche-ticket-client.md pour le demandeur,
// 06-fiche-ticket-gestionnaire.md pour le support. Historique : VIGIE-9 ; échanges : VIGIE-29, en
// bulles et onglets depuis VIGIE-52.

const ROLES_SUPPORT = ['GESTIONNAIRE', 'ADMIN'];
const TEXTE_MAX = 500;
// Requalification (VIGIE-5) : mêmes règles que le serveur (prioriteService), vérifiées ici pour
// répondre tout de suite ; le serveur reste celui qui décide
const MOTIF_MIN = 10;
const STATUTS_CLOS = ['TERMINE', 'ABANDONNE'];
const ICONE_16 = { size: 16, strokeWidth: TRAIT_ICONE, 'aria-hidden': true };

// L'application n'a pas d'icône de canal dans icones.js : écran par défaut
const iconeCanal = (canal) => {
  const Icone = ICONES_CANAL[canal] ?? Monitor;
  return <Icone {...ICONE_16} />;
};

const nomComplet = (personne) => (personne ? `${personne.prenom} ${personne.nom}` : '');

// `icone` : l'icône déjà construite (<User size={16} … />)
function Information({ icone, libelle, children }) {
  return (
    <div className={styles.ligne}>
      <dt>
        {icone}
        {libelle}
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

function Personne({ personne }) {
  if (!personne) return 'Non assigné';
  return (
    <span className={styles.personne}>
      <Avatar id={personne._id} prenom={personne.prenom} nom={personne.nom} taille={24} />
      {nomComplet(personne)}
    </span>
  );
}

function Chargement() {
  return (
    <div className={styles.page} aria-busy="true" aria-label="Chargement du ticket">
      <Skeleton largeur={220} hauteur={12} />
      <Skeleton largeur={360} hauteur={28} />
      <Skeleton largeur={100} hauteur={28} />
      <Skeleton hauteur={140} />
    </div>
  );
}

// Frise des 4 jalons (cadrage 9.8, décision 9.11) et phrase de suivi, calculées depuis le ticket
function suiviDuTicket(ticket) {
  const heure = (date) => formaterDateHeure(date);
  const termine = ticket.statut === 'TERMINE';
  const faits = [
    true,
    Boolean(ticket.vuParSupportLe || ticket.datePriseEnCharge),
    Boolean(ticket.datePriseEnCharge),
    termine,
  ];
  const courant = faits.indexOf(false);
  const etat = (index) => (faits[index] ? 'fait' : index === courant ? 'courant' : 'aVenir');
  const enAttente = ticket.statut === 'EN_ATTENTE_DEMANDEUR';

  const jalons = [
    { libelle: 'Reçu', detail: heure(ticket.createdAt) },
    { libelle: 'Vu par le support', detail: ticket.vuParSupportLe && heure(ticket.vuParSupportLe) },
    {
      libelle: 'Pris en charge',
      detail:
        ticket.datePriseEnCharge &&
        `${nomComplet(ticket.technicien)}, ${heure(ticket.datePriseEnCharge)}`,
      mention: enAttente ? 'En attente de votre réponse' : undefined,
    },
    {
      libelle: 'Terminé',
      detail: termine
        ? heure(ticket.dateCloture)
        : ticket.echeanceSla && `prévu avant ${formaterEcheance(ticket.echeanceSla)}`,
    },
  ].map((jalon, index) => ({ ...jalon, etat: etat(index) }));

  const echeance = ticket.echeanceSla && formaterEcheance(ticket.echeanceSla);
  let message;
  if (termine) message = `Résolu le ${heure(ticket.dateCloture)}.`;
  else if (enAttente) {
    // Le ticket ne repart pas tout seul quand le demandeur répond : c'est le technicien qui le
    // reprend, et le délai avec lui (décision du 09/12/2026, cadrage 3.1)
    message =
      'Le support attend votre réponse. Le délai reprendra quand le support reprendra votre demande.';
    // Relance (VIGIE-21) : jamais de clôture automatique, seulement une relance annoncée
    if (ticket.relancePrevueLe)
      message += ` Sans réponse de votre part, nous vous relancerons le ${formaterJourMois(ticket.relancePrevueLe)}.`;
  } else if (ticket.datePriseEnCharge)
    message = `${nomComplet(ticket.technicien)} s’en occupe depuis le ${heure(ticket.datePriseEnCharge)}. Prochaine étape : résolution prévue avant ${echeance}.`;
  else message = `Votre demande est arrivée. Résolution prévue avant ${echeance}.`;

  return { jalons, message };
}

// Barre d'actions du support (fiche 06) : prise en charge et changement de statut
function ActionsSupport({ ticket, utilisateur, onAction, enCours }) {
  const prisParMoi = ticket.technicien?._id === utilisateur.id;
  // Ticket abandonné qu'on n'a pas pris : aucune action, donc pas de barre (sinon une carte blanche
  // vide s'affiche sous le titre). Un ticket terminé garde « Rouvrir le ticket » (VIGIE-30), pour
  // tout le support et pas seulement son technicien.
  const aucuneAction = ticket.statut === 'ABANDONNE' && !prisParMoi;
  if (aucuneAction) return null;
  return (
    <div className={styles.actions}>
      {/* La prise en charge se fait par « Me l'assigner », à côté de « Technicien » (décision du
          10/12/2026) : le bouton « Prendre en charge » du haut a été retiré */}
      {prisParMoi && (
        <span className={styles.prisParMoi}>
          <Check {...ICONE_16} />
          Pris en charge par vous
        </span>
      )}
      {ticket.transitionsPossibles?.length > 0 && (
        <MenuStatut
          statut={ticket.statut}
          possibles={ticket.transitionsPossibles}
          disabled={Boolean(enCours)}
          onChoisir={(statut) => onAction('statut', statut)}
        />
      )}
      {/* Réouverture par le support (VIGIE-30) : à tout moment, avec un motif */}
      {ticket.statut === 'TERMINE' && (
        <Button
          variante="secondaire"
          icone={RotateCcw}
          disabled={Boolean(enCours)}
          onClick={() => onAction('reouverture')}
        >
          Rouvrir le ticket
        </Button>
      )}
      {!STATUTS_CLOS.includes(ticket.statut) && (
        <Button
          variante="secondaire"
          icone={Flag}
          disabled={Boolean(enCours)}
          onClick={() => onAction('priorite')}
        >
          Requalifier la priorité
        </Button>
      )}
      {/* VIGIE-16 : rattacher ce ticket à un autre, tant qu'il est ouvert */}
      {!STATUTS_CLOS.includes(ticket.statut) && (
        <Button
          variante="secondaire"
          icone={GitMerge}
          disabled={Boolean(enCours)}
          onClick={() => onAction('doublon')}
        >
          Marquer comme doublon
        </Button>
      )}
      {/* VIGIE-54 : transmettre à l'équipe de développement, une seule fois par ticket ouvert, et
          seulement si l'intégration est configurée côté serveur (jiraActif) */}
      {ticket.jiraActif && !ticket.jiraIssue && !STATUTS_CLOS.includes(ticket.statut) && (
        <Button
          variante="secondaire"
          className={styles.boutonJira}
          icone={Send}
          chargement={enCours === 'jira' && 'Création…'}
          disabled={Boolean(enCours)}
          onClick={() => onAction('jira')}
        >
          Créer une issue Jira
        </Button>
      )}
      {/* Une fois créée, l'action laisse place au lien vers l'issue (critère de VIGIE-54) */}
      {ticket.jiraIssue && (
        <Button
          variante="secondaire"
          className={styles.boutonJira}
          icone={SquareArrowOutUpRight}
          href={ticket.jiraIssue.url}
        >
          Voir l’issue Jira {ticket.jiraIssue.cle}
        </Button>
      )}
    </div>
  );
}

export function FicheTicket() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { utilisateur } = useAuth();
  const [ticket, setTicket] = useState(null);
  const [erreur, setErreur] = useState(null); // 'introuvable' | 'reseau'
  const [erreurAction, setErreurAction] = useState(null);
  const [enCours, setEnCours] = useState(null); // action en cours : 'prise' | 'statut' | 'priorite'
  const [modale, setModale] = useState(null); // 'TERMINE' | 'ABANDONNE' | 'PRIORITE' | 'REOUVERTURE'
  // VIGIE-30 : le demandeur vient de contester, on lui confirme la réouverture (parcours 3)
  const [contesteParMoi, setContesteParMoi] = useState(false);
  const [saisie, setSaisie] = useState({ cause: '', solution: '', motif: '', priorite: '' });
  const [erreursSaisie, setErreursSaisie] = useState({});
  // VIGIE-29 : erreur d'envoi d'un commentaire, et attribution à un technicien
  const [erreurCommentaire, setErreurCommentaire] = useState(null);
  // VIGIE-52 : commentaires arrivés en direct (mis en surbrillance) ; idsVus garde ceux déjà
  // affichés, pour reconnaître les nouveaux au rechargement suivant
  const [nouveaux, setNouveaux] = useState(new Set());
  const idsVus = useRef(null);
  const [gestionnaires, setGestionnaires] = useState([]);
  const [technicienChoisi, setTechnicienChoisi] = useState('');
  // Liste volatile fournie uniquement aux membres du support.
  const [presence, setPresence] = useState({ ticketId: null, personnes: [] });

  const support = ROLES_SUPPORT.includes(utilisateur.role);
  // « … est en train d'écrire… » (VIGIE-13) : éphémère, relayé par Socket.io, rien en base
  const { ecrivent, signalerSaisie, arreterSaisie } = useEcritureEnDirect(id, utilisateur.id);
  // Retour vers la liste d'où l'on vient (« Tous les tickets » avec ses filtres), sinon vers
  // l'accueil du rôle : « Mes demandes » pour un client, « À traiter » pour le support
  const location = useLocation();
  const accueil = MENU_PAR_ROLE[utilisateur.role]?.[0];
  const retour = location.state?.retour?.chemin?.startsWith('/')
    ? location.state.retour
    : accueil && { chemin: accueil.chemin, libelle: accueil.libelle };

  // Gestionnaires proposés pour l'attribution : tout le support peut attribuer (le responsable DSI
  // a le rôle GESTIONNAIRE, cadrage §2)
  useEffect(() => {
    if (!support) return;
    appelerApi('/tickets/gestionnaires')
      .then(setGestionnaires)
      .catch(() => setErreurAction('Impossible de charger la liste des techniciens.'));
  }, [support]);

  // Affiche la fiche renvoyée par l'API. Les commentaires des autres, inconnus jusque-là, sont en
  // surbrillance ; jamais au premier affichage (rien n'est « nouveau »), ni les nôtres (l'événement
  // de notre propre envoi peut arriver avant la réponse du POST)
  const recevoir = useCallback(
    (fiche, enDirect) => {
      const commentaires = fiche.commentaires ?? [];
      const vus = idsVus.current;
      const arrives =
        enDirect && vus
          ? commentaires.filter((c) => !vus.has(c._id) && c.auteur?._id !== utilisateur.id)
          : [];
      setNouveaux(new Set(arrives.map((c) => c._id)));
      idsVus.current = new Set(commentaires.map((c) => c._id));
      setTicket(fiche);
    },
    [utilisateur.id],
  );

  // Les états ne changent que dans la réponse de l'API, jamais directement dans l'effet
  const charger = useCallback(
    (enDirect = false) => {
      appelerApi(`/tickets/${id}`)
        .then((fiche) => recevoir(fiche, enDirect))
        .catch((err) => setErreur(err.status === 404 ? 'introuvable' : 'reseau'));
    },
    [id, recevoir],
  );
  useEffect(() => {
    // Autre ticket : ses commentaires ne sont pas « nouveaux »
    idsVus.current = null;
    charger();
  }, [charger]);

  // Temps réel (VIGIE-12) : on rejoint la room du ticket ; à chaque modification annoncée par le
  // serveur, on recharge le ticket par l'API, qui reste la source de vérité
  useEffect(() => {
    const rejoindre = () => socket.emit('ticket:rejoindre', id, () => {});
    const surModification = (evenement) => evenement._id === id && charger(true);
    const surPresence = (evenement) => {
      if (evenement.ticketId === id) setPresence(evenement);
    };
    const surDeconnexion = () => setPresence({ ticketId: null, personnes: [] });
    // Abonnements avant rejoindre : ne pas perdre le premier état de présence.
    socket.on('ticket:presence', surPresence);
    socket.on('disconnect', surDeconnexion);
    socket.on('connect', rejoindre);
    socket.on('ticket:modifie', surModification);
    if (socket.connected) rejoindre();
    return () => {
      if (socket.connected) socket.emit('ticket:quitter', id, () => {});
      socket.off('ticket:presence', surPresence);
      socket.off('disconnect', surDeconnexion);
      socket.off('connect', rejoindre);
      socket.off('ticket:modifie', surModification);
    };
  }, [id, charger]);

  function reessayer() {
    setErreur(null);
    setTicket(null);
    charger();
  }

  // Appel d'une action ; la fiche renvoyée par l'API remplace l'ancienne. L'erreur d'un commentaire
  // s'affiche sous son formulaire, celle des autres actions dans le bandeau du haut (une seule fois)
  async function executer(type, chemin, options) {
    const afficherErreur = type === 'commentaire' ? setErreurCommentaire : setErreurAction;
    setEnCours(type);
    afficherErreur(null);
    try {
      recevoir(await appelerApi(chemin, options), false);
      return true;
    } catch (err) {
      // 409 : un collègue a agi entre-temps, on recharge pour montrer l'état réel
      if (err.status === 409) charger();
      afficherErreur(err.message);
      return false;
    } finally {
      setEnCours(null);
    }
  }

  // VIGIE-29 : commentaire visible du demandeur, des suiveurs et du support. Renvoie true si
  // l'API l'a enregistré : le champ de réponse se vide alors (EchangesTicket).
  // VIGIE-47 : « interne » vient de la case du support ; le serveur refuse le drapeau à un client.
  function envoyerCommentaire(texte, interne = false) {
    if (enCours) return Promise.resolve(false);
    // Le message part : on n'est plus « en train d'écrire »
    arreterSaisie();
    return executer('commentaire', `/tickets/${id}/commentaires`, {
      methode: 'POST',
      corps: { texte, interne },
    });
  }

  // VIGIE-29 : attribuer ou réattribuer le ticket à un gestionnaire
  async function confirmerAttribution(event) {
    event.preventDefault();
    if (!technicienChoisi || enCours) return;
    const reussi = await executer('attribution', `/tickets/${id}/technicien`, {
      methode: 'PATCH',
      corps: { technicienId: technicienChoisi },
    });
    if (reussi) setTechnicienChoisi('');
  }

  function surAction(type, statut) {
    if (type === 'prise') {
      // « Me l'assigner » : un ticket NOUVEAU passe par la prise en charge atomique (VIGIE-8, 409 si
      // un collègue l'a pris avant) ; un ticket déjà suivi par un autre se réattribue (VIGIE-29)
      if (ticket.statut === 'NOUVEAU') {
        executer('prise', `/tickets/${id}/prise-en-charge`, { methode: 'POST' });
      } else {
        executer('prise', `/tickets/${id}/technicien`, {
          methode: 'PATCH',
          corps: { technicienId: utilisateur.id },
        });
      }
    } else if (type === 'jira') {
      executer('jira', `/tickets/${id}/jira`, { methode: 'POST' });
    } else if (type === 'doublon') {
      setErreurAction(null);
      setModale('DOUBLON');
    } else if (type === 'reouverture') {
      setSaisie({ cause: '', solution: '', motif: '', priorite: '' });
      setErreursSaisie({});
      setErreurAction(null);
      setModale('REOUVERTURE');
    } else if (type === 'priorite') {
      // La liste part de la priorité actuelle, comme sur la capture
      setSaisie({ cause: '', solution: '', motif: '', priorite: ticket.prioriteFinale });
      setErreursSaisie({});
      setErreurAction(null);
      setModale('PRIORITE');
    } else if (statut === 'TERMINE' || statut === 'ABANDONNE') {
      // Clôture et abandon demandent une saisie : on ouvre la fenêtre correspondante
      setSaisie({ cause: '', solution: '', motif: '' });
      setErreursSaisie({});
      setModale(statut);
    } else {
      executer('statut', `/tickets/${id}/statut`, { methode: 'PATCH', corps: { statut } });
    }
  }

  async function confirmerModale() {
    const champs = modale === 'TERMINE' ? ['cause', 'solution'] : ['motif'];
    const manquants = {};
    for (const champ of champs) {
      if (!saisie[champ].trim()) manquants[champ] = 'Ce champ est obligatoire.';
    }
    setErreursSaisie(manquants);
    if (Object.keys(manquants).length) return;

    const corps = { statut: modale };
    for (const champ of champs) corps[champ] = saisie[champ];
    const reussi = await executer('statut', `/tickets/${id}/statut`, { methode: 'PATCH', corps });
    if (reussi) setModale(null);
  }

  async function confirmerRequalification() {
    const manquants = {};
    if (saisie.priorite === ticket.prioriteFinale) {
      manquants.priorite = 'Le ticket a déjà cette priorité.';
    }
    // Motif facultatif depuis le 10/12 : le serveur n'enregistre rien s'il est vide
    setErreursSaisie(manquants);
    if (Object.keys(manquants).length) return;

    const corps = { priorite: saisie.priorite, motif: saisie.motif };
    const reussi = await executer('priorite', `/tickets/${id}/priorite`, {
      methode: 'PATCH',
      corps,
    });
    if (reussi) setModale(null);
  }

  // Contestation (demandeur) et réouverture (support) : même route, le serveur vérifie qui peut
  // rouvrir et jusqu'à quand (VIGIE-30)
  function rouvrir(motif) {
    return executer('reouverture', `/tickets/${id}/reouverture`, {
      methode: 'POST',
      corps: { motif },
    });
  }

  async function contester(motif) {
    const reussi = await rouvrir(motif);
    if (reussi) setContesteParMoi(true);
    return reussi;
  }

  // VIGIE-25 : note de satisfaction du demandeur ; le serveur vérifie qui note et le statut
  function noter(satisfaction) {
    return executer('satisfaction', `/tickets/${id}/satisfaction`, {
      methode: 'PUT',
      corps: { satisfaction },
    });
  }

  async function confirmerReouverture() {
    if (saisie.motif.trim().length < MOTIF_MIN) {
      setErreursSaisie({ motif: `Indiquez un motif (${MOTIF_MIN} caractères minimum).` });
      return;
    }
    if (await rouvrir(saisie.motif.trim())) setModale(null);
  }

  // VIGIE-16 : le ticket est abandonné et rattaché au principal choisi ; la fiche se recharge
  async function rattacher(principal) {
    const reussi = await executer('doublon', `/tickets/${id}/doublon`, {
      methode: 'POST',
      corps: { principalId: principal._id },
    });
    if (reussi) setModale(null);
  }

  const modifierSaisie = (champ) => (event) => {
    setSaisie({ ...saisie, [champ]: event.target.value });
    setErreursSaisie({ ...erreursSaisie, [champ]: undefined });
  };

  let contenu;
  if (erreur === 'introuvable') {
    // Introuvable ou non autorisé : même message, on ne révèle pas l'existence du ticket
    contenu = (
      <EmptyState
        icone={Ticket}
        titre="Ce ticket n’existe plus ou ne vous est pas accessible"
        texte="Il a peut-être été fusionné avec un autre ticket. Retrouvez vos demandes depuis l’accueil."
        action={
          accueil && (
            // Texte de la fiche 05 pour le client ; « Retour à l’accueil » pour les autres rôles
            // (« Retour à à traiter » ne se dit pas)
            <Button onClick={() => navigate(accueil.chemin)}>
              {utilisateur.role === 'CLIENT' ? 'Retour à mes demandes' : 'Retour à l’accueil'}
            </Button>
          )
        }
      />
    );
  } else if (erreur) {
    contenu = (
      <ErrorState
        titre="Impossible de charger le ticket"
        texte="Le serveur ne répond pas. Réessayez dans un instant."
        onReessayer={reessayer}
      />
    );
  } else if (!ticket) {
    contenu = <Chargement />;
  } else {
    const parMoi = ticket.demandeur?._id === utilisateur.id;
    const abandonne = ticket.statut === 'ABANDONNE';
    // Carte « Le problème est-il résolu ? » : le demandeur seul, pas les suiveurs (VIGIE-30)
    const contestable = !support && parMoi && ticket.statut === 'TERMINE';
    // « Me l'assigner » (décision du 10/12/2026) : ticket ouvert dont on n'est pas le technicien. Un
    // ticket NOUVEAU se prend en charge (GESTIONNAIRE, ADMIN) ; un ticket déjà suivi se réattribue,
    // et seul un GESTIONNAIRE peut être technicien (VIGIE-29)
    const peutSAssigner =
      support &&
      !STATUTS_CLOS.includes(ticket.statut) &&
      ticket.technicien?._id !== utilisateur.id &&
      (ticket.statut === 'NOUVEAU' || utilisateur.role === 'GESTIONNAIRE');
    contenu = (
      <div className={styles.page}>
        <div className={styles.entete}>
          <p className={`${styles.meta} chiffres`}>
            {ticket.reference} · signalé {parMoi ? 'par vous ' : ''}le{' '}
            {formaterDateHeure(ticket.createdAt)}
          </p>
          <h1 className="text-display-lg">{ticket.titre}</h1>
          <div className={styles.badges}>
            <StatusBadge statut={ticket.statut} taille={28} />
            {support && <PriorityBadge priorite={ticket.prioriteFinale} />}
          </div>
        </div>

        {support && (
          <ActionsSupport
            ticket={ticket}
            utilisateur={utilisateur}
            onAction={surAction}
            enCours={enCours}
          />
        )}
        {/* Attribution (VIGIE-29) : tout le support, tant que le ticket n'est pas clos */}
        {support && !STATUTS_CLOS.includes(ticket.statut) && (
          <section className={styles.carte} aria-label="Attribution du technicien">
            <h2 className={styles.titreCommentaires}>Attribuer un technicien</h2>
            <form onSubmit={confirmerAttribution} className={styles.formulaireCommentaire}>
              <Select
                libelle="Technicien responsable"
                obligatoire
                value={technicienChoisi}
                onChange={(event) => setTechnicienChoisi(event.target.value)}
              >
                <option value="">Sélectionner un technicien</option>
                {gestionnaires.map((gestionnaire) => (
                  <option
                    key={gestionnaire._id}
                    value={gestionnaire._id}
                    disabled={gestionnaire._id === ticket.technicien?._id}
                  >
                    {nomComplet(gestionnaire)}
                    {gestionnaire._id === ticket.technicien?._id ? ' (actuel)' : ''}
                  </option>
                ))}
              </Select>
              <Button
                type="submit"
                disabled={!technicienChoisi || Boolean(enCours)}
                chargement={enCours === 'attribution' && 'Attribution…'}
              >
                {ticket.technicien ? 'Réattribuer le ticket' : 'Attribuer le ticket'}
              </Button>
            </form>
          </section>
        )}

        {/* L'erreur d'une contestation s'affiche sous son motif, dans la carte */}
        {erreurAction && !modale && !contestable && (
          <p className={styles.bandeau} role="alert">
            <CircleAlert size={18} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
            {erreurAction}
          </p>
        )}

        {/* Abandonné : pas de frise, un message avec le motif (fiche 05) */}
        {abandonne ? (
          <p className={styles.messageAbandon}>
            {ticket.doublonDe ? (
              // VIGIE-16, fiche 05 : « Abandonné : rattaché à INC-1015 (doublon). Vous suivez
              // désormais ce ticket. » (le demandeur et les suiveurs sont devenus suiveurs)
              <>
                Abandonné : rattaché à{' '}
                <Link to={`/tickets/${ticket.doublonDe._id}`} className={styles.lienTicket}>
                  {ticket.doublonDe.reference}
                </Link>{' '}
                (doublon).{!support && ' Vous suivez désormais ce ticket.'}
              </>
            ) : (
              <>Abandonné{ticket.motifAbandon ? ` : ${ticket.motifAbandon}` : '.'}</>
            )}
          </p>
        ) : (
          !support && (
            <ProgressTracker {...suiviDuTicket(ticket)}>
              {/* Position dans la file et estimation (VIGIE-41) : ticket NOUVEAU seulement */}
              <SuiviFile ticket={ticket} />
            </ProgressTracker>
          )
        )}

        {/* Contestation (VIGIE-30, fiche 05 et parcours 3) : le demandeur seul, pas les suiveurs */}
        {contestable && (
          <CarteContestation
            ticket={ticket}
            onRouvrir={contester}
            enCours={enCours === 'reouverture'}
            onNoter={noter}
            notation={enCours === 'satisfaction'}
            erreur={erreurAction}
          />
        )}
        {contesteParMoi && ticket.statut === 'EN_COURS' && (
          <EncartRouvert technicien={ticket.technicien} />
        )}

        {/* Deux colonnes (fiches 05 et 06) : pour le demandeur, Informations à gauche (5/12) et
            échanges à droite (7/12) ; pour le support, l'inverse */}
        <div className={support ? styles.colonnesSupport : styles.colonnesClient}>
          <div className={styles.colonne}>
            <section className={styles.carte} aria-label="Informations">
              <dl className={styles.informations}>
                <Information
                  icone={<IconeService nom={ticket.service?.nom} size={16} />}
                  libelle="Service"
                >
                  {ticket.service?.nom}
                </Information>
                {support && (
                  <>
                    <Information icone={<Layers {...ICONE_16} />} libelle="Domaine">
                      {LIBELLES_DOMAINE[ticket.domaine]}
                    </Information>
                    <Information icone={<UserRound {...ICONE_16} />} libelle="Demandeur">
                      <Personne personne={ticket.demandeur} />
                    </Information>
                    {/* VIGIE-14 : canal d'origine, et créateur quand le ticket est saisi pour un tiers */}
                    {ticket.canal && (
                      <Information icone={iconeCanal(ticket.canal)} libelle="Canal">
                        {LIBELLES_CANAL[ticket.canal]}
                      </Information>
                    )}
                    {ticket.createur && ticket.createur._id !== ticket.demandeur?._id && (
                      <Information icone={<PenLine {...ICONE_16} />} libelle="Créé par">
                        <Personne personne={ticket.createur} />
                      </Information>
                    )}
                  </>
                )}
                <Information icone={<User {...ICONE_16} />} libelle="Technicien">
                  {/* Sans technicien : « Non assigné » laisse place à « Me l'assigner » au survol
                      et au focus clavier (décision du 10/12/2026) ; le nom lu reste l'action */}
                  {peutSAssigner && !ticket.technicien ? (
                    <button
                      type="button"
                      className={styles.assignerAuSurvol}
                      aria-label="Me l’assigner"
                      disabled={Boolean(enCours)}
                      onClick={() => surAction('prise')}
                    >
                      <span className={styles.auRepos}>
                        {enCours === 'prise' ? 'Assignation…' : 'Non assigné'}
                      </span>
                      <span className={styles.auSurvol} aria-hidden="true">
                        Me l’assigner
                      </span>
                    </button>
                  ) : (
                    <span className={styles.valeurAvecAction}>
                      <Personne personne={ticket.technicien} />
                      {peutSAssigner && (
                        <Button
                          variante="tertiaire"
                          taille="sm"
                          chargement={enCours === 'prise' && 'Assignation…'}
                          disabled={Boolean(enCours)}
                          onClick={() => surAction('prise')}
                        >
                          Me l’assigner
                        </Button>
                      )}
                    </span>
                  )}
                </Information>
                <Information icone={<Calendar {...ICONE_16} />} libelle="Signalé le">
                  {formaterDateHeure(ticket.createdAt)}
                </Information>
                {ticket.echeanceSla && (
                  <Information icone={<Clock {...ICONE_16} />} libelle="Échéance">
                    {formaterDateHeure(ticket.echeanceSla)}
                  </Information>
                )}
                {/* VIGIE-16, fiche 06 : « Doublons · 1 rattaché (INC-1026) » */}
                {support && ticket.doublons?.length > 0 && (
                  <Information icone={<GitMerge {...ICONE_16} />} libelle="Doublons">
                    {ticket.doublons.length} rattaché{ticket.doublons.length > 1 ? 's' : ''} (
                    {ticket.doublons.map((doublon, index) => (
                      <span key={doublon._id}>
                        {index > 0 && ', '}
                        <Link to={`/tickets/${doublon._id}`} className={styles.lienTicket}>
                          {doublon.reference}
                        </Link>
                      </span>
                    ))}
                    )
                  </Information>
                )}
                {/* VIGIE-54 : « Issue Jira · PROJ-123 », ouverte dans un nouvel onglet */}
                {ticket.jiraIssue && (
                  <Information icone={<SquareArrowOutUpRight {...ICONE_16} />} libelle="Issue Jira">
                    <a
                      href={ticket.jiraIssue.url}
                      target="_blank"
                      rel="noreferrer"
                      className={styles.lienTicket}
                    >
                      {ticket.jiraIssue.cle}
                    </a>
                  </Information>
                )}
                {support && (
                  <Information icone={<RotateCcw {...ICONE_16} />} libelle="Réouvertures">
                    <span className="chiffres">{ticket.nbReouvertures ?? 0}</span>
                  </Information>
                )}
                <Information icone={<History {...ICONE_16} />} libelle="Dernière modification">
                  {formaterDateHeure(ticket.updatedAt)}
                </Information>
                {ticket.dateCloture && (
                  <Information icone={<CalendarCheck {...ICONE_16} />} libelle="Clôturé le">
                    {formaterDateHeure(ticket.dateCloture)}
                  </Information>
                )}
              </dl>

              {/* Résolution structurée (VIGIE-44), visible du demandeur et du support */}
              {ticket.resolution && (
                <div className={styles.bloc}>
                  {/* Ticket rouvert (VIGIE-30) : la résolution est gardée jusqu'à la prochaine
                    clôture, qui la remplace (cadrage 9.9) */}
                  <h2 className={styles.libelleBloc}>
                    {ticket.statut === 'TERMINE' ? 'Résolution' : 'Résolution précédente'}
                  </h2>
                  <p className={styles.texteResolution}>
                    <strong>Cause :</strong> {ticket.resolution.cause}
                  </p>
                  <p className={styles.texteResolution}>
                    <strong>Solution :</strong> {ticket.resolution.solution}
                  </p>
                  {ticket.resolution.auteur && (
                    <p className={styles.auteurResolution}>
                      {nomComplet(ticket.resolution.auteur)} a clos le ticket le{' '}
                      {formaterDateHeure(ticket.resolution.date)}.
                    </p>
                  )}
                </div>
              )}

              <div className={styles.bloc}>
                <h2 className={styles.libelleBloc}>Description</h2>
                <p className={styles.description}>{ticket.description}</p>
              </div>
            </section>

            {/* Pièces jointes (VIGIE-35) : carte à part, sous les informations (fiche 06) */}
            <PiecesJointesTicket ticketId={ticket._id} piecesJointes={ticket.piecesJointes} />
          </div>

          {/* Échanges et historique (VIGIE-52), rechargés avec la fiche à chaque ticket:modifie.
              Le LECTEUR consulte seulement : pas de champ de réponse */}
          <div className={`${styles.colonne} ${styles.colonneEchanges}`}>
            <EchangesTicket
              ticket={ticket}
              utilisateurId={utilisateur.id}
              support={support}
              peutRepondre={utilisateur.role !== 'LECTEUR'}
              onEnvoyer={envoyerCommentaire}
              envoiEnCours={enCours === 'commentaire'}
              erreur={erreurCommentaire}
              nouveaux={nouveaux}
              ecrivent={ecrivent}
              onSaisie={signalerSaisie}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        retour={retour}
        presence={
          support && presence.ticketId === id
            ? presence.personnes.filter((personne) => personne.id !== utilisateur.id)
            : []
        }
      />
      <div className={styles.conteneur}>{contenu}</div>

      <Modal
        ouverte={modale === 'TERMINE'}
        titre="Terminer le ticket"
        onFermer={() => setModale(null)}
        actions={
          <>
            <Button variante="secondaire" onClick={() => setModale(null)}>
              Annuler
            </Button>
            <Button chargement={enCours && 'Clôture…'} onClick={confirmerModale}>
              Terminer le ticket
            </Button>
          </>
        }
      >
        <p>
          Décrivez la cause et la solution : elles serviront pour les incidents similaires.
          N’indiquez aucune donnée personnelle.
        </p>
        <TextArea
          libelle="Cause"
          obligatoire
          maxLength={TEXTE_MAX}
          value={saisie.cause}
          onChange={modifierSaisie('cause')}
          compteur={{ valeur: saisie.cause.length, max: TEXTE_MAX }}
          erreur={erreursSaisie.cause}
        />
        <TextArea
          libelle="Solution"
          obligatoire
          maxLength={TEXTE_MAX}
          value={saisie.solution}
          onChange={modifierSaisie('solution')}
          compteur={{ valeur: saisie.solution.length, max: TEXTE_MAX }}
          erreur={erreursSaisie.solution}
        />
        {erreurAction && <p className={styles.erreurModale}>{erreurAction}</p>}
      </Modal>

      <Modal
        ouverte={modale === 'ABANDONNE'}
        titre="Abandonner le ticket"
        onFermer={() => setModale(null)}
        actions={
          <>
            <Button variante="secondaire" onClick={() => setModale(null)}>
              Annuler
            </Button>
            <Button variante="danger" chargement={enCours && 'Abandon…'} onClick={confirmerModale}>
              Abandonner
            </Button>
          </>
        }
      >
        <p>Le ticket sera clos sans résolution. Le demandeur verra le motif.</p>
        <TextArea
          libelle="Motif"
          obligatoire
          maxLength={TEXTE_MAX}
          placeholder="Demande annulée, doublon de VIG-0042…"
          value={saisie.motif}
          onChange={modifierSaisie('motif')}
          erreur={erreursSaisie.motif}
        />
        {erreurAction && <p className={styles.erreurModale}>{erreurAction}</p>}
      </Modal>

      {/* Doublon (VIGIE-16) : la fenêtre ne s'affiche qu'une fois le ticket chargé */}
      {ticket && (
        <FenetreDoublon
          ticket={ticket}
          ouverte={modale === 'DOUBLON'}
          onFermer={() => setModale(null)}
          onValider={rattacher}
          enCours={enCours === 'doublon'}
          erreur={erreurAction}
        />
      )}

      {/* Réouverture par le support (VIGIE-30) */}
      <Modal
        ouverte={modale === 'REOUVERTURE'}
        titre="Rouvrir le ticket"
        onFermer={() => setModale(null)}
        actions={
          <>
            <Button variante="secondaire" onClick={() => setModale(null)}>
              Annuler
            </Button>
            <Button chargement={enCours && 'Réouverture…'} onClick={confirmerReouverture}>
              Rouvrir le ticket
            </Button>
          </>
        }
      >
        <p>
          Le ticket repasse En cours chez {nomComplet(ticket?.technicien) || 'son technicien'} et le
          délai repart. Le demandeur verra le motif dans l’historique.
        </p>
        <TextArea
          libelle="Motif"
          obligatoire
          maxLength={TEXTE_MAX}
          placeholder="Expliquez la raison au demandeur…"
          value={saisie.motif}
          onChange={modifierSaisie('motif')}
          erreur={erreursSaisie.motif}
        />
        {erreurAction && <p className={styles.erreurModale}>{erreurAction}</p>}
      </Modal>

      {/* Requalification (VIGIE-5, fiche 06 et capture composants-03-modales) */}
      <Modal
        ouverte={modale === 'PRIORITE'}
        titre="Requalifier la priorité"
        onFermer={() => setModale(null)}
        actions={
          <>
            <Button variante="secondaire" onClick={() => setModale(null)}>
              Annuler
            </Button>
            <Button chargement={enCours && 'Requalification…'} onClick={confirmerRequalification}>
              Requalifier
            </Button>
          </>
        }
      >
        <p className={styles.calculee}>
          Calculée : <PriorityBadge priorite={ticket?.prioriteCalculee} />
        </p>
        <Select
          libelle="Nouvelle priorité"
          facultatif
          value={saisie.priorite}
          onChange={modifierSaisie('priorite')}
          erreur={erreursSaisie.priorite}
          apercu={<PriorityBadge priorite={saisie.priorite} />}
        >
          {Object.entries(LIBELLES_PRIORITE).map(([valeur, libelle]) => (
            <option key={valeur} value={valeur}>
              {libelle}
            </option>
          ))}
        </Select>
        <TextArea
          libelle="Motif"
          obligatoire
          maxLength={TEXTE_MAX}
          placeholder="Expliquez la raison au demandeur…"
          value={saisie.motif}
          onChange={modifierSaisie('motif')}
          erreur={erreursSaisie.motif}
        />
        {erreurAction && <p className={styles.erreurModale}>{erreurAction}</p>}
      </Modal>
    </>
  );
}
