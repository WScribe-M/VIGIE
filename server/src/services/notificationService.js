import mongoose from 'mongoose';
import { Notification, Ticket, User } from '../models/index.js';
import { emettre, ROOM_PILOTAGE, ROOM_SUPPORT, roomUtilisateur } from '../socket/index.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';
import { config } from '../config/env.js';
import { destinatairesStatut, envoyerEmailsStatut } from './emailService.js';
import { formaterNumero } from './numeroService.js';
import { niveauSla } from './slaService.js';

// Notifications (cadrage 5, VIGIE-11) : chaque notification est d'abord enregistrée en base, puis
// émise dans la room personnelle user:<id>. Une personne hors ligne la retrouve à sa connexion
// (GET /api/notifications) : le badge de la cloche reste exact.

// Panneau : les 50 plus récentes suffisent (les lues sont supprimées au bout de 90 jours)
const LISTE_MAX = 50;
// echeanceSla, statut et dateStatut : le temps restant d'une alerte SLA (« reste 34 min »)
const CHAMPS_TICKET = 'numero titre prioriteFinale service statut dateStatut echeanceSla';

// Notifications de l'état des services (VIGIE-42), par état pris par le service
const TYPE_PAR_ETAT_SERVICE = { PERTURBE: 'SERVICE_PERTURBE', OPERATIONNEL: 'SERVICE_RETABLI' };
const TYPES_ETAT_SERVICE = Object.values(TYPE_PAR_ETAT_SERVICE);

// Forme renvoyée par l'API et par Socket.io : la même, pour que le client n'ait qu'un format
function versClient(notification, ticket) {
  return {
    _id: String(notification._id),
    type: notification.type,
    niveau: notification.niveau,
    lu: notification.lu,
    date: notification.date,
    ticket: ticket && {
      _id: String(ticket._id),
      reference: formaterNumero(ticket.numero),
      titre: ticket.titre,
      prioriteFinale: ticket.prioriteFinale,
      service: ticket.service ? { nom: ticket.service.nom } : null,
      // Alerte SLA : niveau et temps restant (ou de retard) à cet instant, comme le badge de délai
      ...(notification.type === 'ALERTE_SLA' && { sla: niveauSla(ticket) }),
      // Relance (VIGIE-21) : le texte dépend du statut actuel (réponse attendue ou confirmation)
      ...(notification.type === 'RELANCE' && { statut: ticket.statut }),
      // Changement de statut (VIGIE-22) : le statut pris à la date de la notification ; à défaut
      // (réouverture notifiée au technicien, VIGIE-30), le statut actuel
      ...(notification.type === 'CHANGEMENT_STATUT' && {
        statut: notification.statut ?? ticket.statut,
      }),
    },
    // État des services (VIGIE-42) : pas de ticket, mais le service et le message public
    ...(TYPES_ETAT_SERVICE.includes(notification.type) && {
      service: notification.service && {
        _id: String(notification.service._id ?? notification.service),
        nom: notification.service.nom,
      },
      message: notification.message,
    }),
    // Pour écrire « reste 1 j » : longueur d'une journée ouvrée, en minutes
    ...(notification.type === 'ALERTE_SLA' && {
      minutesParJour: config.sla.fin - config.sla.debut,
    }),
  };
}

// Nouveau ticket : une notification pour chaque GESTIONNAIRE actif (décision du 20/11), sauf la
// personne qui a créé le ticket. L'ADMIN ne gère pas les tickets au quotidien : il n'en reçoit pas.
export async function notifierNouveauTicket(ticketId, createurId) {
  const ticket = await Ticket.findById(ticketId)
    .select(CHAMPS_TICKET)
    .populate('service', 'nom')
    .lean();
  const gestionnaires = await User.find({
    role: 'GESTIONNAIRE',
    actif: true,
    _id: { $ne: createurId },
  })
    .select('_id')
    .lean();

  const notifications = await Notification.insertMany(
    gestionnaires.map(({ _id }) => ({
      destinataire: _id,
      type: 'NOUVEAU_TICKET',
      ticket: ticketId,
    })),
  );
  for (const notification of notifications) {
    emettre(
      roomUtilisateur(notification.destinataire),
      'notification:nouvelle',
      versClient(notification, ticket),
    );
  }
  // Pour les listes du support (« À traiter », VIGIE-31) et « Tous les tickets », que le LECTEUR
  // consulte aussi (room pilotage) : elles se rechargent par l'API
  emettre([ROOM_SUPPORT, ROOM_PILOTAGE], 'ticket:cree', { _id: String(ticketId) });
}

// Notification d'un technicien sur un de ses tickets : contestation par le demandeur ou
// réouverture par un collègue (VIGIE-30). Enregistrée en base, puis émise dans sa room personnelle.
export async function notifierTechnicien(ticketId, technicienId, type) {
  const [notification, ticket] = await Promise.all([
    Notification.create({ destinataire: technicienId, type, ticket: ticketId }),
    Ticket.findById(ticketId).select(CHAMPS_TICKET).populate('service', 'nom').lean(),
  ]);
  emettre(roomUtilisateur(technicienId), 'notification:nouvelle', versClient(notification, ticket));
}

// Alerte SLA (VIGIE-20) : prévient le technicien du ticket ; sans technicien utilisable (ticket encore
// NOUVEAU, ADMIN, compte désactivé), tous les GESTIONNAIRE actifs, comme pour un nouveau ticket.
// L'ADMIN n'en reçoit pas (décision du 20/11).
// Les modèles et la diffusion s'injectent pour tester le choix des destinataires sans base de données.
export async function notifierAlerteSla(
  ticketId,
  niveau,
  technicienId,
  { modeles = { Ticket, User, Notification }, diffuser = emettre } = {},
) {
  const ticket = await modeles.Ticket.findById(ticketId)
    .select(CHAMPS_TICKET)
    .populate('service', 'nom')
    .lean();
  // Le technicien n'est prévenu que s'il peut encore agir : un GESTIONNAIRE actif. Un ADMIN qui a pris
  // le ticket ou un compte désactivé ne reçoit rien ; ce sont alors les gestionnaires, comme pour un
  // ticket non assigné.
  const technicien = technicienId
    ? await modeles.User.findOne({ _id: technicienId, role: 'GESTIONNAIRE', actif: true })
        .select('_id')
        .lean()
    : null;
  const destinataires = technicien
    ? [technicien._id]
    : (await modeles.User.find({ role: 'GESTIONNAIRE', actif: true }).select('_id').lean()).map(
        ({ _id }) => _id,
      );

  const notifications = await modeles.Notification.insertMany(
    destinataires.map((destinataire) => ({
      destinataire,
      type: 'ALERTE_SLA',
      ticket: ticketId,
      niveau,
    })),
  );
  for (const notification of notifications) {
    diffuser(
      roomUtilisateur(notification.destinataire),
      'notification:nouvelle',
      versClient(notification, ticket),
    );
  }
}

// Ticket créé au nom d'un tiers (VIGIE-14, fiche 04) : le demandeur apprend qu'un ticket a été ouvert
// pour lui. Enregistrée en base puis émise dans sa room personnelle, comme les autres. Le modèle et
// la diffusion s'injectent pour tester sans base de données.
export async function notifierCreationPourTiers(
  ticketId,
  demandeurId,
  { modeles = { Ticket, Notification }, diffuser = emettre } = {},
) {
  const [notification, ticket] = await Promise.all([
    modeles.Notification.create({
      destinataire: demandeurId,
      type: 'TICKET_CREE_POUR_VOUS',
      ticket: ticketId,
    }),
    modeles.Ticket.findById(ticketId).select(CHAMPS_TICKET).populate('service', 'nom').lean(),
  ]);
  diffuser(roomUtilisateur(demandeurId), 'notification:nouvelle', versClient(notification, ticket));
}

// VIGIE-28 : notification durable a chaque collegue mis en copie des la creation.
export async function notifierPersonnesEnCopie(
  ticketId,
  ids,
  { modeles = { Ticket, Notification }, diffuser = emettre } = {},
) {
  if (!ids.length) return;
  const [notifications, ticket] = await Promise.all([
    modeles.Notification.insertMany(
      ids.map((destinataire) => ({ destinataire, type: 'TICKET_EN_COPIE', ticket: ticketId })),
    ),
    modeles.Ticket.findById(ticketId).select(CHAMPS_TICKET).populate('service', 'nom').lean(),
  ]);
  for (const notification of notifications) {
    diffuser(
      roomUtilisateur(notification.destinataire),
      'notification:nouvelle',
      versClient(notification, ticket),
    );
  }
}

// Doublon marqué par le support (VIGIE-16) : le demandeur et les suiveurs du doublon apprennent
// qu'ils suivent désormais le ticket principal, vers lequel pointe la notification
export async function notifierRattachement(principalId, destinataires) {
  if (!destinataires.length) return;
  const [notifications, ticket] = await Promise.all([
    Notification.insertMany(
      destinataires.map((destinataire) => ({
        destinataire,
        type: 'TICKET_RATTACHE',
        ticket: principalId,
      })),
    ),
    Ticket.findById(principalId).select(CHAMPS_TICKET).populate('service', 'nom').lean(),
  ]);
  for (const notification of notifications) {
    emettre(
      roomUtilisateur(notification.destinataire),
      'notification:nouvelle',
      versClient(notification, ticket),
    );
  }
}

// Changement de statut (VIGIE-22) : une notification CHANGEMENT_STATUT pour les mêmes personnes que
// l'e-mail (demandeur, suiveurs, personnes en copie, sans l'auteur, comptes actifs seulement).
// exclus : personnes déjà prévenues du même événement par une autre notification (le technicien
// d'un ticket rouvert, le demandeur et les suiveurs d'un doublon rattaché), pour ne pas les
// prévenir deux fois. Les modèles et la diffusion s'injectent pour tester sans base de données.
export async function notifierChangementStatut(
  ticketId,
  statut,
  auteurId,
  { exclus = [], modeles = { Ticket, User, Notification }, diffuser = emettre } = {},
) {
  const ticket = await modeles.Ticket.findById(ticketId)
    .select(`${CHAMPS_TICKET} demandeur suiveurs enCopie`)
    .populate('service', 'nom')
    .lean();
  if (!ticket) return;
  const dejaPrevenus = exclus.map(String);
  const ids = destinatairesStatut(ticket, auteurId).filter((id) => !dejaPrevenus.includes(id));
  if (!ids.length) return;
  const comptes = await modeles.User.find({ _id: { $in: ids }, actif: true })
    .select('_id')
    .lean();
  if (!comptes.length) return;

  const notifications = await modeles.Notification.insertMany(
    comptes.map(({ _id }) => ({
      destinataire: _id,
      type: 'CHANGEMENT_STATUT',
      ticket: ticketId,
      statut,
    })),
  );
  for (const notification of notifications) {
    diffuser(
      roomUtilisateur(notification.destinataire),
      'notification:nouvelle',
      versClient(notification, ticket),
    );
  }
}

// Point d'entrée appelé après chaque changement de statut enregistré : notification dans
// l'application, puis e-mail aux mêmes personnes. Ne lève jamais d'erreur : le statut est déjà
// enregistré, une panne de notification ne doit pas faire échouer l'action. L'e-mail n'est pas
// attendu (la réponse ne dépend pas du serveur SMTP) et reste envoyé aux personnes « exclues » :
// l'exclusion n'évite que les doublons dans la cloche.
// La notification et l'e-mail s'injectent pour tester une panne sans base de données.
export async function prevenirChangementStatut(
  ticketId,
  statut,
  auteurId,
  { exclus = [], notifier = notifierChangementStatut, envoyerEmails = envoyerEmailsStatut } = {},
) {
  try {
    await notifier(ticketId, statut, auteurId, { exclus });
  } catch (err) {
    console.error('Notification du changement de statut impossible :', err);
  }
  envoyerEmails(ticketId, auteurId);
}

// État des services (VIGIE-42, décision du 10/12) : quand le support déclare un service perturbé,
// puis rétabli, tous les CLIENT actifs sont prévenus dans la cloche. VIGIE sert une seule entreprise :
// une panne de la messagerie les concerne tous, qu'ils aient un ticket ou non. Le support n'est pas
// notifié : c'est l'un d'eux qui fait le changement, et « À traiter » comme « État des services » le
// montrent en direct. Pas d'e-mail. Les modèles et la diffusion s'injectent pour tester sans base.
export async function notifierEtatService(
  service,
  { modeles = { User, Notification }, diffuser = emettre } = {},
) {
  const type = TYPE_PAR_ETAT_SERVICE[service.etat];
  if (!type) return;
  const clients = await modeles.User.find({ role: 'CLIENT', actif: true }).select('_id').lean();
  if (!clients.length) return;
  const notifications = await modeles.Notification.insertMany(
    clients.map(({ _id }) => ({
      destinataire: _id,
      type,
      service: service._id,
      message: service.message,
    })),
  );
  const pourService = { _id: service._id, nom: service.nom };
  for (const notification of notifications) {
    diffuser(
      roomUtilisateur(notification.destinataire),
      'notification:nouvelle',
      versClient({ ...lireDocument(notification), service: pourService }, null),
    );
  }
}

// insertMany renvoie des documents Mongoose ; les tests, des objets simples
function lireDocument(notification) {
  return typeof notification.toObject === 'function' ? notification.toObject() : notification;
}

// Mes notifications, les plus récentes d'abord, et le nombre de non lues (badge de la cloche)
export async function listerNotifications(utilisateur, { nonLuesSeulement = false } = {}) {
  const filtre = { destinataire: utilisateur.id };
  if (nonLuesSeulement) filtre.lu = false;

  const [notifications, nonLues] = await Promise.all([
    Notification.find(filtre)
      .select('type niveau lu date ticket service message')
      .sort({ date: -1 })
      .limit(LISTE_MAX)
      .populate({
        path: 'ticket',
        select: CHAMPS_TICKET,
        populate: { path: 'service', select: 'nom' },
      })
      .populate('service', 'nom')
      .lean(),
    Notification.countDocuments({ destinataire: utilisateur.id, lu: false }),
  ]);
  return { notifications: notifications.map((n) => versClient(n, n.ticket)), nonLues };
}

// Le destinataire est dans le filtre : on ne peut marquer que ses propres notifications.
// Celle d'un autre répond 404, comme une notification inexistante.
export async function marquerLue(id, utilisateur) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Notification introuvable');
  }
  const resultat = await Notification.updateOne(
    { _id: id, destinataire: utilisateur.id },
    { $set: { lu: true } },
  );
  if (!resultat.matchedCount) {
    throw new ErreurHttp(404, 'Notification introuvable');
  }
  return {
    nonLues: await Notification.countDocuments({ destinataire: utilisateur.id, lu: false }),
  };
}

export async function toutMarquerLu(utilisateur) {
  await Notification.updateMany(
    { destinataire: utilisateur.id, lu: false },
    { $set: { lu: true } },
  );
  return { nonLues: 0 };
}

// Relance (VIGIE-21) : le demandeur seul, s'il a encore un compte actif. Les suiveurs ne sont pas
// relancés : c'est au demandeur de répondre, de confirmer ou de contester.
export async function notifierRelance(
  ticketId,
  demandeurId,
  { modeles = { Ticket, User, Notification }, diffuser = emettre } = {},
) {
  const demandeur = await modeles.User.findOne({ _id: demandeurId, actif: true })
    .select('_id')
    .lean();
  if (!demandeur) return;
  const [notification, ticket] = await Promise.all([
    modeles.Notification.create({ destinataire: demandeur._id, type: 'RELANCE', ticket: ticketId }),
    modeles.Ticket.findById(ticketId).select(CHAMPS_TICKET).populate('service', 'nom').lean(),
  ]);
  diffuser(
    roomUtilisateur(demandeur._id),
    'notification:nouvelle',
    versClient(notification, ticket),
  );
}
