import mongoose from 'mongoose';

import { Ticket, User } from '../models/index.js';
import {
  emettre,
  ROOM_PILOTAGE,
  ROOM_SUPPORT,
  roomsConcernes,
  roomTicket,
} from '../socket/index.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';
import { minutesOuvreesEntre } from './slaService.js';
import { STATUTS_CLOS } from './statutService.js';
import { lireTicket } from './ticketService.js';
import { filtreTicketsVisibles, peutVoirTicket } from './visibiliteService.js';

// Assignation d'un technicien et commentaires sur un ticket (VIGIE-29).

export const COMMENTAIRE_MAX = 2000;

// Le responsable DSI a le rôle GESTIONNAIRE (cadrage §2) : comme pour le cycle de vie (VIGIE-7),
// tout le support peut attribuer un ticket. La route le vérifie déjà ; le service aussi, pour
// rester sûr s'il est appelé d'ailleurs.
const ROLES_SUPPORT = ['GESTIONNAIRE', 'ADMIN'];

function verifierId(id) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
}

// Mêmes rooms que ticketService, dont « Mes demandes » des clients concernés (VIGIE-18)
function signalerModification(ticket) {
  const rooms = [roomTicket(ticket._id), ROOM_SUPPORT, ROOM_PILOTAGE, ...roomsConcernes(ticket)];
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

// Tous ceux qui voient le ticket peuvent y commenter (demandeur, suiveurs, support), sauf le
// LECTEUR, en lecture seule. Les commentaires sont publics : les notes internes (VIGIE-47)
// devront être filtrées pour les CLIENT, à la lecture comme à l'émission Socket.io.
export async function ajouterCommentaire(id, donnees, utilisateur, maintenant = new Date()) {
  if (utilisateur.role === 'LECTEUR') {
    throw new ErreurHttp(403, 'Accès en lecture seule');
  }
  verifierId(id);
  const texte = verifierCommentaire(donnees);

  // Le filtre de visibilité dans la mise à jour : un ticket invisible n'est pas modifié
  const ticket = await Ticket.findOneAndUpdate(
    { _id: id, ...filtreTicketsVisibles(utilisateur) },
    { $push: { commentaires: { auteur: utilisateur.id, texte, date: maintenant } } },
    { returnDocument: 'after' },
  )
    .select('_id statut demandeur suiveurs enCopie')
    .lean();
  if (!ticket) {
    // Même réponse pour un ticket inexistant ou invisible : on ne révèle pas les tickets des autres
    throw new ErreurHttp(404, 'Ticket introuvable');
  }

  signalerModification(ticket);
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
// - la note reste modifiable tant que le ticket est terminé : un clic sur une autre étoile corrige
//   une erreur de clic, sans écran de confirmation.
export function verifierSatisfaction(actuel, donnees, utilisateur) {
  const demandeur = actuel.demandeur?._id ?? actuel.demandeur;
  if (utilisateur.role !== 'CLIENT' || String(demandeur) !== String(utilisateur.id)) {
    throw new ErreurHttp(403, 'Seul le demandeur peut noter ce ticket');
  }
  if (actuel.statut !== 'TERMINE') {
    throw new ErreurHttp(409, 'Seul un ticket terminé peut être noté');
  }
  // Number.isInteger refuse aussi le texte (« 4 »), 4,5 et null
  const note = donnees?.satisfaction;
  if (!Number.isInteger(note) || note < SATISFACTION_MIN || note > SATISFACTION_MAX) {
    throw new ErreurHttp(
      400,
      `La note doit être un nombre entier de ${SATISFACTION_MIN} à ${SATISFACTION_MAX}`,
    );
  }
  return note;
}

// Enregistre la note sur le ticket. Ce n'est ni un statut, ni une assignation, ni une priorité :
// pas d'entrée dans l'historique (AGENTS.md).
export async function noterSatisfaction(id, donnees, utilisateur) {
  verifierId(id);
  const actuel = await Ticket.findById(id).select('statut demandeur suiveurs enCopie').lean();
  // Un ticket invisible répond comme un ticket inexistant
  if (!actuel || !peutVoirTicket(utilisateur, actuel)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const satisfaction = verifierSatisfaction(actuel, donnees, utilisateur);

  // État attendu dans le filtre (CONTRIBUTING, requêtes MongoDB) : si le ticket a été rouvert
  // entre la lecture et l'écriture, rien n'est écrit (409)
  const ticket = await Ticket.findOneAndUpdate(
    { _id: id, demandeur: utilisateur.id, statut: 'TERMINE' },
    { $set: { satisfaction } },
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
