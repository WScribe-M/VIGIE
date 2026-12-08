
import { access } from 'node:fs/promises';
import mongoose from 'mongoose';
import { Ticket } from '../models/index.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';
import { cheminPieceJointe } from './pieceJointeService.js';
import { filtreTicketsVisibles } from './visibiliteService.js';

// VIGIE-35 : le téléchargement est réservé aux personnes qui peuvent
// consulter le ticket. Le nom du fichier stocké n'est jamais fourni
// directement par l'utilisateur.

export async function trouverPieceJointe(ticketId, pieceJointeId, utilisateur) {
  // Identifiants invalides et ressources non autorisées renvoient le
  // même code 404 : cela évite de révéler l'existence d'un ticket.
  if (
    !mongoose.isObjectIdOrHexString(ticketId) ||
    !mongoose.isObjectIdOrHexString(pieceJointeId)
  ) {
    throw new ErreurHttp(404, 'Pièce jointe introuvable');
  }

  const ticket = await Ticket.findOne({
    _id: ticketId,
    ...filtreTicketsVisibles(utilisateur),
  })
    .select('piecesJointes')
    .lean();

  if (!ticket) {
    throw new ErreurHttp(404, 'Pièce jointe introuvable');
  }

  const pieceJointe = ticket.piecesJointes?.find(
    (piece) => String(piece._id) === String(pieceJointeId),
  );

  if (!pieceJointe) {
    throw new ErreurHttp(404, 'Pièce jointe introuvable');
  }

  // Le chemin est construit à partir du nom généré par Multer,
  // jamais du nom original envoyé par l'utilisateur.
  const chemin = cheminPieceJointe(pieceJointe.nomStocke);

  try {
    await access(chemin);
  } catch {
    // Un fichier manquant ne doit pas provoquer une erreur 500.
    throw new ErreurHttp(404, 'Pièce jointe introuvable');
  }

  return {
    chemin,
    nomOriginal: pieceJointe.nomOriginal,
    typeMime: pieceJointe.typeMime,
  };
}
