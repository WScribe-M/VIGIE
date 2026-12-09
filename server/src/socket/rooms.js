import mongoose from 'mongoose';
import { Ticket } from '../models/index.js';
import { peutVoirNotesInternes, peutVoirTicket } from '../services/visibiliteService.js';

// Rooms Socket.io (cadrage, section 5). Les droits sont vérifiés ici, côté serveur :
// le client ne choisit jamais lui-même la room qu'il rejoint.

const ROLES_SUPPORT = ['GESTIONNAIRE', 'ADMIN'];
const ROLES_PILOTAGE = ['GESTIONNAIRE', 'LECTEUR', 'ADMIN'];
const ROLES_ADMINISTRATION = ['ADMIN'];

// Noms des rooms, à réutiliser par les services pour émettre (voir emettre() dans index.js)
export const roomUtilisateur = (id) => `user:${id}`;
export const roomTicket = (id) => `ticket:${id}`;
// Notes internes (VIGIE-47, cadrage 5) : seulement le support et le LECTEUR ayant ouvert le ticket.
// Une note interne n'est émise que dans cette room, jamais dans ticket:<id> ni dans user:<id>.
export const roomTicketInterne = (id) => `ticket:${id}:interne`;
export const ROOM_SUPPORT = 'support';
export const ROOM_PILOTAGE = 'pilotage';
// Écran « Utilisateurs » (VIGIE-37) : un autre administrateur voit la liste changer
export const ROOM_ADMINISTRATION = 'administration';

// Rooms personnelles des personnes qui voient le ticket dans « Mes demandes » (VIGIE-18) :
// le demandeur, les suiveurs et les personnes en copie. Accepte des identifiants ou des documents
// déjà « populés ».
export function roomsConcernes(ticket) {
  const personnes = [ticket.demandeur, ...(ticket.suiveurs ?? []), ...(ticket.enCopie ?? [])];
  const ids = personnes.filter(Boolean).map((personne) => String(personne._id ?? personne));
  return [...new Set(ids)].map(roomUtilisateur);
}

// Rooms rejointes dès la connexion, selon l'identité et le rôle lus dans le jeton
export function roomsAutomatiques(utilisateur) {
  const rooms = [roomUtilisateur(utilisateur.id)];
  if (ROLES_SUPPORT.includes(utilisateur.role)) {
    rooms.push(ROOM_SUPPORT);
  }
  if (ROLES_PILOTAGE.includes(utilisateur.role)) {
    rooms.push(ROOM_PILOTAGE);
  }
  if (ROLES_ADMINISTRATION.includes(utilisateur.role)) {
    rooms.push(ROOM_ADMINISTRATION);
  }
  return rooms;
}

// Ne charge que les champs utiles à peutVoirTicket
async function chargerTicket(ticketId) {
  return Ticket.findById(ticketId).select('demandeur suiveurs enCopie').lean();
}

// Rejoindre la room d'un ticket : mêmes règles de visibilité que l'API.
// Un ticket inexistant et un ticket interdit donnent la même réponse, pour ne pas révéler
// quels tickets existent. « charger » est remplaçable pour tester sans base de données.
export async function rejoindreTicket(socket, ticketId, charger = chargerTicket) {
  if (!mongoose.isObjectIdOrHexString(ticketId)) {
    return { ok: false, message: 'Ticket introuvable' };
  }
  // Un départ peut arriver pendant l'attente de MongoDB : chaque intention plus récente
  // invalide l'ancienne. La présence n'est jamais recréée par un join tardif.
  socket.data.generationsTicket ??= new Map();
  const generation = (socket.data.generationsTicket.get(ticketId) ?? 0) + 1;
  socket.data.generationsTicket.set(ticketId, generation);
  const ticket = await charger(ticketId);
  if (socket.disconnected || socket.data.generationsTicket.get(ticketId) !== generation) {
    return { ok: false, message: 'Ticket introuvable' };
  }
  if (!ticket || !peutVoirTicket(socket.data.utilisateur, ticket)) {
    return { ok: false, message: 'Ticket introuvable' };
  }
  await socket.join(roomTicket(ticketId));
  // Le serveur décide seul de l'accès aux notes internes, d'après le rôle lu dans le jeton
  if (peutVoirNotesInternes(socket.data.utilisateur)) {
    await socket.join(roomTicketInterne(ticketId));
  }
  return { ok: true };
}

export async function quitterTicket(socket, ticketId) {
  if (!mongoose.isObjectIdOrHexString(ticketId)) {
    return { ok: false, message: 'Ticket introuvable' };
  }
  // Invalide d'abord toutes les demandes rejoindre encore en attente.
  socket.data.generationsTicket ??= new Map();
  socket.data.generationsTicket.set(
    ticketId,
    (socket.data.generationsTicket.get(ticketId) ?? 0) + 1,
  );
  await socket.leave(roomTicket(ticketId));
  await socket.leave(roomTicketInterne(ticketId));
  return { ok: true };
}
