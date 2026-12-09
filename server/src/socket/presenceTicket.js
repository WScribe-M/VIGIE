// VIGIE-17 : présence éphémère, calculée depuis les rooms Socket.io (aucune écriture en base).
// Pour respecter la confidentialité des demandeurs, seuls les membres du support sont listés
// et seuls les membres du support reçoivent ces informations.
import { roomTicket } from './rooms.js';

const estSupport = (utilisateur) => ['GESTIONNAIRE', 'ADMIN'].includes(utilisateur?.role);

export function personnesPresentes(io, ticketId) {
  const room = io.sockets.adapter.rooms.get(roomTicket(ticketId)) ?? new Set();
  const personnes = new Map();
  for (const socketId of room) {
    const socket = io.sockets.sockets.get(socketId);
    const utilisateur = socket?.data.utilisateur;
    if (!estSupport(utilisateur)) continue;
    if (!personnes.has(utilisateur.id)) {
      personnes.set(utilisateur.id, {
        id: utilisateur.id,
        prenom: socket.data.presence?.prenom ?? utilisateur.prenom,
        nom: socket.data.presence?.nom ?? utilisateur.nom,
      });
    }
  }
  return [...personnes.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function diffuserPresence(io, ticketId) {
  const room = io.sockets.adapter.rooms.get(roomTicket(ticketId)) ?? new Set();
  const personnes = personnesPresentes(io, ticketId);
  // Émettre aux sockets autorisés, pas à la room ticket (qui peut contenir des CLIENTS).
  for (const socketId of room) {
    const socket = io.sockets.sockets.get(socketId);
    if (estSupport(socket?.data.utilisateur)) {
      socket.emit('ticket:presence', { ticketId, personnes });
    }
  }
}
