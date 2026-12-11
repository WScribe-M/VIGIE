import mongoose from 'mongoose';

import { Ticket, User } from '../models/index.js';
import {
  emettre,
  ROOM_PILOTAGE,
  ROOM_SUPPORT,
  roomsConcernes,
  roomTicket,
  roomTicketInterne,
} from '../socket/index.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';
import { prevenirChangementStatut } from './notificationService.js';
import { minutesOuvreesEntre } from './slaService.js';
import {
  clotureMinPourNoter,
  DELAI_SATISFACTION_JOURS,
  dateLimiteSatisfaction,
  DELAI_MODIFICATION_SATISFACTION_MINUTES,
  peutModifierNote,
  premiereNoteMinPourModifier,
  STATUTS_CLOS,
} from './statutService.js';
import { signalerFileModifiee } from './suiviService.js';
import { lireTicket } from './ticketService.js';
import { filtreTicketsVisibles, peutVoirTicket } from './visibiliteService.js';

// Assignation d'un technicien et commentaires sur un ticket (VIGIE-29).

export const COMMENTAIRE_MAX = 2000;

// Le responsable DSI a le rôle GESTIONNAIRE (cadrage §2) : comme pour le cycle de vie (VIGIE-7),
// tout le support peut attribuer un ticket. La route le vérifie déjà ; le service aussi, pour
// rester sûr s'il est appelé d'ailleurs.
const ROLES_SUPPORT = ['GESTIONNAIRE', 'ADMIN'];

function roomsPubliques(ticket) {
  return [roomTicket(ticket._id), ROOM_SUPPORT, ROOM_PILOTAGE, ...roomsConcernes(ticket)];
}

function verifierId(id) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
}

// Mêmes rooms que ticketService, dont « Mes demandes » des clients concernés (VIGIE-18).
// L'événement ne contient que l'identifiant et le statut : chacun recharge par l'API.
function signalerModification(ticket, rooms = roomsPubliques(ticket)) {
  emettre(rooms, 'ticket:modifie', {
    _id: String(ticket._id),
    statut: ticket.statut,
  });
}

// Modification à appliquer pour une attribution. Pure, pour être testée sans base.
// Un ticket encore NOUVEAU passe EN_COURS : être attribué vaut prise en charge (cadrage 3.1).
// Pas de motif dans l'historique : il s'afficherait sous la ligne de la frise (VIGIE-9), et le
// motif est réservé à ce que le demandeur doit lire (abandon, requalification…).
export function preparerAttribution(actuel, technicienId, utilisateur, maintenant) {
  if (STATUTS_CLOS.includes(actuel.statut)) {
    throw new ErreurHttp(409, 'Impossible d’attribuer un ticket clos');
  }
  if (String(actuel.technicien) === String(technicienId)) {
    throw new ErreurHttp(400, 'Ce technicien est déjà affecté au ticket');
  }

  const $set = { technicien: technicienId };
  const historique = [];
  if (actuel.statut === 'NOUVEAU') {
    Object.assign($set, {
      statut: 'EN_COURS',
      dateStatut: maintenant,
      datePriseEnCharge: maintenant,
      // Délai de prise en charge en minutes ouvrées (Pilotage, VIGIE-24)
      minutesPriseEnCharge: minutesOuvreesEntre(actuel.createdAt, maintenant),
    });
    historique.push({
      auteur: utilisateur.id,
      champ: 'statut',
      ancienneValeur: 'NOUVEAU',
      nouvelleValeur: 'EN_COURS',
      date: maintenant,
    });
  }
  historique.push({
    auteur: utilisateur.id,
    champ: 'technicien',
    ancienneValeur: actuel.technicien ?? null,
    nouvelleValeur: technicienId,
    date: maintenant,
  });

  return {
    // État attendu dans le filtre (CONTRIBUTING, requêtes MongoDB) : si un collègue a pris le
    // ticket ou changé son statut entre la lecture et l'écriture, rien n'est écrit (409)
    filtre: { _id: actuel._id, statut: actuel.statut, technicien: actuel.technicien ?? null },
    miseAJour: { $set, $push: { historique: { $each: historique } } },
  };
}

export async function attribuerTechnicien(id, technicienId, utilisateur, maintenant = new Date()) {
  if (!ROLES_SUPPORT.includes(utilisateur.role)) {
    throw new ErreurHttp(403, 'Seul le support peut attribuer un technicien');
  }
  verifierId(id);
  if (!mongoose.isObjectIdOrHexString(technicienId)) {
    throw new ErreurHttp(400, 'Technicien invalide');
  }

  const technicien = await User.findOne({ _id: technicienId, role: 'GESTIONNAIRE', actif: true })
    .select('_id')
    .lean();
  if (!technicien) {
    throw new ErreurHttp(400, 'Le technicien doit être un gestionnaire actif');
  }

  const actuel = await Ticket.findById(id).select('statut technicien createdAt').lean();
  if (!actuel) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }

  const { filtre, miseAJour } = preparerAttribution(
    actuel,
    technicien._id,
    utilisateur,
    maintenant,
  );
  const ticket = await Ticket.findOneAndUpdate(filtre, miseAJour, { returnDocument: 'after' })
    .select('_id statut demandeur suiveurs enCopie')
    .lean();
  if (!ticket) {
    throw new ErreurHttp(409, 'Le ticket a été modifié entre-temps : rechargez-le');
  }

  signalerModification(ticket);
  // Un ticket NOUVEAU attribué passe En cours : notification et e-mail aux personnes concernées
  // (VIGIE-22)
  if (actuel.statut === 'NOUVEAU') {
    await prevenirChangementStatut(id, 'EN_COURS', utilisateur.id);
  }
  // Attribuer un ticket NOUVEAU vaut prise en charge : il quitte la file (VIGIE-41)
  if (actuel.statut === 'NOUVEAU') await signalerFileModifiee();
  return lireTicket(id, utilisateur);
}

// Texte d'un commentaire, nettoyé. Pure, pour être testée sans base.
export function verifierCommentaire(donnees) {
  const contenu = donnees?.texte;
  if (typeof contenu !== 'string' || !contenu.trim()) {
    throw new ErreurHttp(400, 'Le commentaire ne peut pas être vide');
  }
  const texte = contenu.trim();
  if (texte.length > COMMENTAIRE_MAX) {
    throw new ErreurHttp(400, `Le commentaire ne peut pas dépasser ${COMMENTAIRE_MAX} caractères`);
  }
  return texte;
}

// Case « Note interne » (VIGIE-47). Pure, pour être testée sans base. Absente : commentaire public.
// Un CLIENT qui envoie le drapeau reçoit 403 et non un commentaire public : sa demande est bien
// formée mais son rôle n'y a pas droit, et publier en silence un texte que l'auteur croyait privé
// serait pire qu'un refus.
export function verifierNoteInterne(donnees, utilisateur) {
  const interne = donnees?.interne === undefined ? false : donnees.interne;
  if (typeof interne !== 'boolean') {
    throw new ErreurHttp(400, 'Note interne : vrai ou faux attendu');
  }
  if (interne && !ROLES_SUPPORT.includes(utilisateur.role)) {
    throw new ErreurHttp(403, 'Seul le support peut écrire une note interne');
  }
  return interne;
}

// Rooms prévenues d'un nouveau commentaire. Pure, pour être testée sans serveur Socket.io.
// Une note interne ne va que dans la room interne du ticket (support et LECTEUR qui l'ont ouvert) :
// ni ticket:<id>, où sont aussi le demandeur et les suiveurs, ni leurs rooms personnelles user:<id>.
export function roomsDuCommentaire(ticket, interne) {
  return interne ? [roomTicketInterne(ticket._id)] : roomsPubliques(ticket);
}

// Tous ceux qui voient le ticket peuvent y commenter (demandeur, suiveurs, personnes en copie, support), sauf le
// LECTEUR, en lecture seule. Le support peut cocher « Note interne » (VIGIE-47) : la note est
// retirée des réponses de l'API pour un CLIENT (lireTicket) et n'est émise que vers le support.
export async function ajouterCommentaire(id, donnees, utilisateur, maintenant = new Date()) {
  if (utilisateur.role === 'LECTEUR') {
    throw new ErreurHttp(403, 'Accès en lecture seule');
  }
  verifierId(id);
  const texte = verifierCommentaire(donnees);
  const interne = verifierNoteInterne(donnees, utilisateur);

  // Le filtre de visibilité dans la mise à jour : un ticket invisible n'est pas modifié
  const ticket = await Ticket.findOneAndUpdate(
    { _id: id, ...filtreTicketsVisibles(utilisateur) },
    { $push: { commentaires: { auteur: utilisateur.id, texte, interne, date: maintenant } } },
    // Une note interne ne change pas updatedAt : le demandeur le voit (« Dernière modification »,
    // ordre de « Mes demandes ») et en déduirait qu'il s'est passé quelque chose sur son ticket
    { returnDocument: 'after', timestamps: !interne },
  )
    .select('_id statut demandeur suiveurs enCopie')
    .lean();
  if (!ticket) {
    // Même réponse pour un ticket inexistant ou invisible : on ne révèle pas les tickets des autres
    throw new ErreurHttp(404, 'Ticket introuvable');
  }

  signalerModification(ticket, roomsDuCommentaire(ticket, interne));
  return lireTicket(id, utilisateur);
}

// Note de satisfaction (VIGIE-25, cadrage 3.4) : de 1 à 5, facultative, proposée au demandeur
// quand son ticket est terminé. Elle mesure la qualité du support : le Pilotage en fait la moyenne
// sur le champ `satisfaction` (VIGIE-34).
export const SATISFACTION_MIN = 1;
export const SATISFACTION_MAX = 5;

// Vérifie qui peut noter et renvoie la note. Pure (ticket lu fourni), pour être testée sans base.
// - le demandeur seul, comme pour la contestation : un suiveur n'a pas demandé l'intervention, et
//   une seule note par ticket garde la moyenne juste ;
// - sur un ticket TERMINE seulement : avant, il n'y a rien à juger ; un ticket abandonné n'a pas
//   été résolu ;
// - pendant une semaine après la dernière clôture (DELAI_SATISFACTION_JOURS, statutService) ;
// - une note donnée se corrige pendant 10 minutes, puis elle est définitive (décision du 09/12).
// Renvoie { note, premiere } : premiere est vrai pour la première note du ticket.
export function verifierSatisfaction(actuel, donnees, utilisateur, maintenant = new Date()) {
  const demandeur = actuel.demandeur?._id ?? actuel.demandeur;
  if (utilisateur.role !== 'CLIENT' || String(demandeur) !== String(utilisateur.id)) {
    throw new ErreurHttp(403, 'Seul le demandeur peut noter ce ticket');
  }
  if (actuel.statut !== 'TERMINE') {
    throw new ErreurHttp(409, 'Seul un ticket terminé peut être noté');
  }
  const premiere = actuel.satisfaction == null;
  if (!premiere && !peutModifierNote(actuel, maintenant)) {
    throw new ErreurHttp(
      409,
      `Vous avez déjà noté ce ticket : la note ne se modifie que ${DELAI_MODIFICATION_SATISFACTION_MINUTES} minutes après l’avoir donnée`,
    );
  }
  const limite = dateLimiteSatisfaction(actuel.dateCloture);
  // Le délai d'une semaine vaut pour la première note ; une correction juste après reste permise
  if (premiere && (!limite || maintenant > limite)) {
    throw new ErreurHttp(
      409,
      `Le délai de ${DELAI_SATISFACTION_JOURS} jours pour noter ce ticket est dépassé`,
    );
  }
  // Number.isInteger refuse aussi le texte (« 4 »), 4,5 et null
  const note = donnees?.satisfaction;
  if (!Number.isInteger(note) || note < SATISFACTION_MIN || note > SATISFACTION_MAX) {
    throw new ErreurHttp(
      400,
      `La note doit être un nombre entier de ${SATISFACTION_MIN} à ${SATISFACTION_MAX}`,
    );
  }
  return { note, premiere };
}

// Enregistre la note sur le ticket. Ce n'est ni un statut, ni une assignation, ni une priorité :
// pas d'entrée dans l'historique (AGENTS.md).
export async function noterSatisfaction(id, donnees, utilisateur, maintenant = new Date()) {
  verifierId(id);
  const actuel = await Ticket.findById(id)
    .select('statut demandeur suiveurs enCopie dateCloture satisfaction dateSatisfaction')
    .lean();
  // Un ticket invisible répond comme un ticket inexistant
  if (!actuel || !peutVoirTicket(utilisateur, actuel)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const { note, premiere } = verifierSatisfaction(actuel, donnees, utilisateur, maintenant);

  // État attendu dans le filtre (CONTRIBUTING, requêtes MongoDB), toujours terminé :
  // - première note : pas encore noté (satisfaction: null vaut aussi pour un champ absent),
  //   clôture de moins d'une semaine ; on retient l'heure, qui ouvre les 10 minutes de correction ;
  // - correction : première note de moins de 10 minutes ; l'heure n'est pas changée.
  // Deux clics simultanés ou une réouverture entre-temps : rien n'est écrit (409)
  const filtre = premiere
    ? { satisfaction: null, dateCloture: { $gte: clotureMinPourNoter(maintenant) } }
    : { dateSatisfaction: { $gte: premiereNoteMinPourModifier(maintenant) } };
  const ticket = await Ticket.findOneAndUpdate(
    { _id: id, demandeur: utilisateur.id, statut: 'TERMINE', ...filtre },
    {
      $set: premiere
        ? { satisfaction: note, dateSatisfaction: maintenant }
        : { satisfaction: note },
    },
    { returnDocument: 'after' },
  )
    .select('_id statut demandeur suiveurs enCopie')
    .lean();
  if (!ticket) {
    throw new ErreurHttp(409, 'Le ticket a été modifié entre-temps : rechargez-le');
  }

  // Comme les autres actions : la fiche ouverte ailleurs se recharge
  signalerModification(ticket);
  return lireTicket(id, utilisateur);
}

// Gestionnaires actifs proposés dans la liste « Technicien responsable »
export async function listerGestionnaires() {
  return User.find({ role: 'GESTIONNAIRE', actif: true })
    .select('nom prenom')
    .sort({ nom: 1, prenom: 1 })
    .lean();
}
