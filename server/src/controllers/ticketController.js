import { chercherSimilaires, rejoindreTicket } from '../services/doublonService.js';
import { trouverPieceJointe } from '../services/telechargementPieceJointeService.js';
import {
  changerStatut,
  chercherPrincipaux,
  corrigerDomaine,
  creerTicket,
  estimerTicket,
  lireTicket,
  listerTickets,
  maFile,
  marquerDoublon,
  prendreEnCharge,
  requalifierPriorite,
  rouvrirTicket,
} from '../services/ticketService.js';
import {
  ajouterCommentaire,
  attribuerTechnicien,
  listerGestionnaires,
} from '../services/ticketInteractionService.js';
import { metadonneesPiecesJointes, nettoyerFichiers } from '../services/pieceJointeService.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';

// L'identité vient toujours du jeton (req.utilisateur), jamais du formulaire.

// Avec multipart/form-data, la description arrive sous forme de chaîne JSON.
// Avec une requête JSON classique, elle est déjà un objet : on préserve ce fonctionnement.
export function preparerDonneesCreation(req) {
  const donnees = { ...req.body };

  if (typeof donnees.description === 'string') {
    try {
      donnees.description = JSON.parse(donnees.description);
    } catch {
      throw new ErreurHttp(400, 'Description invalide');
    }
  }

  return donnees;
}

// VIGIE-35 : les fichiers sont reçus par Multer avant d'arriver ici.
// La création conserve les règles métier existantes de ticketService.
export async function creer(req, res) {
  const fichiers = req.files ?? [];

  try {
    const donnees = preparerDonneesCreation(req);
    const piecesJointes = metadonneesPiecesJointes(fichiers);

    const ticket = await creerTicket(donnees, req.utilisateur, piecesJointes);

    res.status(201).json(ticket);
  } catch (erreur) {
    // Une création refusée ne doit pas laisser de fichiers inutiles sur disque.
    try {
      await nettoyerFichiers(fichiers);
    } catch (erreurNettoyage) {
      console.error('Nettoyage des pièces jointes impossible', erreurNettoyage);
    }

    throw erreur;
  }
}

export async function lister(req, res) {
  res.json(await listerTickets(req.utilisateur, req.query));
}

export async function lire(req, res) {
  res.json(await lireTicket(req.params.id, req.utilisateur));
}

export async function modifierDomaine(req, res) {
  res.json(await corrigerDomaine(req.params.id, req.body?.domaine, req.utilisateur));
}

export function estimer(req, res) {
  res.json(estimerTicket(req.query.impact, req.query.urgence));
}

export async function prendre(req, res) {
  res.json(await prendreEnCharge(req.params.id, req.utilisateur));
}

export async function modifierStatut(req, res) {
  res.json(await changerStatut(req.params.id, req.body, req.utilisateur));
}

export async function requalifier(req, res) {
  res.json(await requalifierPriorite(req.params.id, req.body, req.utilisateur));
}

export async function rouvrir(req, res) {
  res.json(await rouvrirTicket(req.params.id, req.body, req.utilisateur));
}

export async function file(req, res) {
  res.json(await maFile(req.utilisateur));
}

// VIGIE-15 : recherche de doublons et suivi d'un ticket existant.
export async function similaires(req, res) {
  res.json(await chercherSimilaires(req.query.titre, req.utilisateur));
}

export async function rejoindre(req, res) {
  res.json(await rejoindreTicket(req.params.id, req.utilisateur));
}

// VIGIE-29 : attribution et commentaires.
export async function attribuer(req, res) {
  res.json(await attribuerTechnicien(req.params.id, req.body?.technicienId, req.utilisateur));
}

export async function commenter(req, res) {
  res.json(await ajouterCommentaire(req.params.id, req.body, req.utilisateur));
}

export async function gestionnaires(req, res) {
  res.json(await listerGestionnaires());
}

// VIGIE-35 : téléchargement sécurisé d'une pièce jointe.
export async function telechargerPieceJointe(req, res) {
  const pieceJointe = await trouverPieceJointe(
    req.params.id,
    req.params.pieceJointeId,
    req.utilisateur,
  );

  res.download(pieceJointe.chemin, pieceJointe.nomOriginal, (erreur) => {
    if (erreur && !res.headersSent) {
      res.status(404).json({ message: 'Téléchargement impossible' });
    }
  });
}

export async function principauxPossibles(req, res) {
  res.json(await chercherPrincipaux(req.params.id, req.query.q));
}

export async function rattacher(req, res) {
  res.json(await marquerDoublon(req.params.id, req.body, req.utilisateur));
}
