import { Server } from 'socket.io';
import { config } from '../config/env.js';
import { authentifierSocket, couperAExpiration } from './authSocket.js';
import { EVENEMENTS_ECRITURE, relayerEcriture } from './ecriture.js';
import { quitterTicket, rejoindreTicket, roomsAutomatiques, roomUtilisateur } from './rooms.js';
import { diffuserPresence } from './presenceTicket.js';

export {
  ROOM_ADMINISTRATION,
  ROOM_PILOTAGE,
  ROOM_SUPPORT,
  roomsConcernes,
  roomTicket,
  roomTicketInterne,
  roomUtilisateur,
} from './rooms.js';

let io = null;

// Événements envoyés par le client : uniquement sans effet durable (cadrage, section 5).
// Le second argument est l'accusé de réception : le client sait si l'accès est accepté.
// Usage côté client : socket.emit('ticket:rejoindre', ticketId, (reponse) => …)
function ecouterClient(socket) {
  socket.on('ticket:rejoindre', (ticketId, repondre) =>
    repondreA(ticketId, repondre, async () => {
      const reponse = await rejoindreTicket(socket, ticketId);
      if (reponse.ok) diffuserPresence(io, ticketId);
      return reponse;
    }),
  );
  socket.on('ticket:quitter', (ticketId, repondre) =>
    repondreA(ticketId, repondre, async () => {
      const reponse = await quitterTicket(socket, ticketId);
      if (reponse.ok) diffuserPresence(io, ticketId);
      return reponse;
    }),
  );
  // « … est en train d'écrire… » (VIGIE-13) : relayé aux autres, sans accusé de réception (le
  // client en envoie un à chaque reprise de frappe, une perte ne gêne pas)
  for (const evenement of EVENEMENTS_ECRITURE) {
    socket.on(evenement, (donnees) =>
      relayerEcriture(socket, evenement, donnees).catch((err) => console.error(err)),
    );
  }
}

// Une erreur (base indisponible…) ne doit ni faire tomber le serveur, ni partir au client en détail
async function repondreA(ticketId, repondre, action) {
  // emit('ticket:rejoindre', callback) sans identifiant : la fonction arrive en premier argument
  if (typeof ticketId === 'function') {
    return ticketId({ ok: false, message: 'Ticket introuvable' });
  }
  let reponse;
  try {
    reponse = await action();
  } catch (err) {
    console.error(err);
    reponse = { ok: false, message: 'Erreur interne' };
  }
  if (typeof repondre === 'function') {
    repondre(reponse);
  }
}

// Branche Socket.io sur le serveur HTTP de l'API (index.js)
export function demarrerTempsReel(serveurHttp) {
  io = new Server(serveurHttp, { cors: { origin: config.clientUrl } });
  io.use(authentifierSocket);
  io.on('connection', (socket) => {
    couperAExpiration(socket);
    socket.join(roomsAutomatiques(socket.data.utilisateur));
    ecouterClient(socket);
    // Le socket a déjà quitté toutes ses rooms au moment de « disconnect ».
    let anciensTickets = [];
    socket.on('disconnecting', () => {
      anciensTickets = [...socket.rooms]
        .filter((room) => room.startsWith('ticket:'))
        .map((room) => room.slice('ticket:'.length));
    });
    socket.on('disconnect', () => {
      for (const ticketId of anciensTickets) diffuserPresence(io, ticketId);
    });
  });
  return io;
}

// Pour les services, après l'enregistrement en base (l'API REST reste la source de vérité) :
// emettre(roomTicket(ticket._id), 'commentaire:cree', commentaire)
// Sans serveur démarré (tests), l'appel ne fait rien.
export function emettre(rooms, evenement, donnees) {
  io?.to(rooms).emit(evenement, donnees);
}

// Événement destiné à tous les connectés, quel que soit leur rôle (service:etat, VIGIE-42). Réservé
// aux événements sans donnée sensible : chacun relit ensuite l'API, qui applique ses droits.
export function emettreATous(evenement, donnees) {
  io?.emit(evenement, donnees);
}

// Identifiants des personnes connectées en direct (« en ligne » sur l'écran Utilisateurs, VIGIE-37).
// Sans serveur démarré (tests), personne n'est en ligne.
export async function utilisateursEnLigne() {
  if (!io) return new Set();
  const sockets = await io.fetchSockets();
  return new Set(sockets.map((socket) => socket.data.utilisateur.id));
}

// Coupe les connexions en direct d'une personne (compte désactivé, rôle changé, VIGIE-37)
export function deconnecterUtilisateur(id) {
  io?.in(roomUtilisateur(id)).disconnectSockets(true);
}
