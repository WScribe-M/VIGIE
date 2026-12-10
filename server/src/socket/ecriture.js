import mongoose from 'mongoose';
import { User } from '../models/index.js';
import { peutVoirNotesInternes } from '../services/visibiliteService.js';
import { roomTicket, roomTicketInterne } from './rooms.js';

// « … est en train d'écrire… » (VIGIE-13, cadrage 5) : événements éphémères envoyés par le client
// (ecriture:debut, ecriture:fin), relayés par le serveur aux autres personnes présentes sur le
// ticket. Rien n'est enregistré en base. Le serveur ajoute lui-même l'auteur : le client ne peut
// pas se faire passer pour quelqu'un d'autre.

export const EVENEMENTS_ECRITURE = ['ecriture:debut', 'ecriture:fin'];

// Room où relayer l'indicateur, ou null si ce socket n'a pas le droit de l'envoyer.
// - Le socket doit déjà être dans la room du ticket : il l'a rejointe par ticket:rejoindre, qui
//   vérifie la visibilité comme l'API. Un ticket qu'il ne voit pas ne reçoit donc rien.
// - Le LECTEUR consulte seulement : il n'écrit pas de commentaire.
// - Pendant la saisie d'une note interne (VIGIE-47), l'indicateur ne part que dans la room interne :
//   un client ne doit même pas savoir qu'une note est en cours.
export function roomEcriture(socket, donnees) {
  const ticketId = donnees?.ticketId;
  if (!mongoose.isObjectIdOrHexString(ticketId)) return null;
  const utilisateur = socket.data.utilisateur;
  if (utilisateur.role === 'LECTEUR') return null;
  if (!socket.rooms.has(roomTicket(ticketId))) return null;
  if (donnees.interne === true) {
    return peutVoirNotesInternes(utilisateur) && socket.rooms.has(roomTicketInterne(ticketId))
      ? roomTicketInterne(ticketId)
      : null;
  }
  return roomTicket(ticketId);
}

// Prénom et nom de l'auteur, lus une fois par connexion puis gardés sur le socket : l'indicateur
// est envoyé à chaque reprise de frappe, inutile de relire la base à chaque fois
async function chargerNom(id) {
  return User.findById(id).select('prenom nom').lean();
}

/**
 * Relaie ecriture:debut ou ecriture:fin aux autres sockets de la room (pas à l'auteur).
 * @param socket    socket de l'auteur
 * @param evenement 'ecriture:debut' | 'ecriture:fin'
 * @param donnees   { ticketId, interne } envoyés par le client
 * @param charger   lecture du nom, remplaçable pour tester sans base
 * @returns true si l'événement a été relayé
 */
export async function relayerEcriture(socket, evenement, donnees, charger = chargerNom) {
  if (!EVENEMENTS_ECRITURE.includes(evenement)) return false;
  const room = roomEcriture(socket, donnees);
  if (!room) return false;
  const { id } = socket.data.utilisateur;
  if (!socket.data.nomAffiche) {
    const compte = await charger(id);
    socket.data.nomAffiche = { prenom: compte?.prenom ?? '', nom: compte?.nom ?? '' };
  }
  socket.to(room).emit(evenement, {
    ticketId: donnees.ticketId,
    auteur: { _id: id, ...socket.data.nomAffiche },
  });
  return true;
}
