import { chercherSimilaires, rejoindreTicket } from '../services/doublonService.js';
import { suiviTicket } from '../services/suiviService.js';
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
  mesDemandes,
  marquerDoublon,
  prendreEnCharge,
  requalifierPriorite,
  rouvrirTicket,
} from '../services/ticketService.js';
import { transmettreAJira, transmettreAutomatiquement } from '../services/jiraService.js';
import {
  ajouterCommentaire,
  attribuerTechnicien,
  listerGestionnaires,
  noterSatisfaction,
} from '../services/ticketInteractionService.js';

import { metadonneesPiecesJointes, nettoyerFichiers } from '../services/pieceJointeService.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';

// L'utilisateur vient toujours du jeton (req.utilisateur), jamais du corps de la requête

// VIGIE-35 : description JSON dans un formulaire multipart.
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

export async function creer(req, res) {
  const fichiers = req.files ?? [];
  try {
    const donnees = preparerDonneesCreation(req);
    const piecesJointes = metadonneesPiecesJointes(fichiers);
    const ticket = await creerTicket(donnees, req.utilisateur, piecesJointes);
    res.status(201).json(ticket);
    // Issue Jira automatique (décision du 10/12/2026) : après la réponse, sans l'attendre ; une
    // panne de Jira est seulement journalisée (le bouton de la fiche permet de réessayer)
    transmettreAutomatiquement(ticket._id, req.utilisateur);
  } catch (erreur) {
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

// Issue Jira pour l'équipe de développement (VIGIE-54)
export async function creerIssue(req, res) {
  res.status(201).json(await transmettreAJira(req.params.id, req.utilisateur));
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

// Doublons à la saisie (VIGIE-15)
export async function similaires(req, res) {
  res.json(await chercherSimilaires(req.query.titre, req.utilisateur));
}

export async function rejoindre(req, res) {
  res.json(await rejoindreTicket(req.params.id, req.utilisateur));
}

// Attribution d'un technicien (VIGIE-29) : technicienId désigne la personne choisie, pas l'auteur
export async function attribuer(req, res) {
  res.json(await attribuerTechnicien(req.params.id, req.body?.technicienId, req.utilisateur));
}

export async function commenter(req, res) {
  res.json(await ajouterCommentaire(req.params.id, req.body, req.utilisateur));
}

// Note de satisfaction (VIGIE-25) : le service vérifie que l'utilisateur du jeton est le demandeur
export async function noter(req, res) {
  res.json(await noterSatisfaction(req.params.id, req.body, req.utilisateur));
}

export async function gestionnaires(req, res) {
  res.json(await listerGestionnaires());
}

export async function demandes(req, res) {
  res.json(await mesDemandes(req.utilisateur));
}

export async function principauxPossibles(req, res) {
  res.json(await chercherPrincipaux(req.params.id, req.query.q));
}

export async function rattacher(req, res) {
  res.json(await marquerDoublon(req.params.id, req.body, req.utilisateur));
}

// VIGIE-35 : téléchargement après vérification de visibilité du ticket.
export async function telechargerPieceJointe(req, res) {
  const pieceJointe = await trouverPieceJointe(
    req.params.id,
    req.params.pieceJointeId,
    req.utilisateur,
  );
  res.download(pieceJointe.chemin, pieceJointe.nomOriginal, (erreur) => {
    if (!erreur) return;
    // Le fichier a pu disparaître du disque après la vérification : 404 pour l'utilisateur, le
    // détail technique reste dans le journal du serveur
    console.error(
      `Téléchargement de la pièce jointe ${req.params.pieceJointeId} impossible :`,
      erreur,
    );
    if (!res.headersSent) {
      res.status(404).json({ message: 'Téléchargement impossible' });
    }
  });
}

// Suivi de la prise en charge (VIGIE-41) : position dans la file et estimation, ticket NOUVEAU
export async function suivi(req, res) {
  res.json(await suiviTicket(req.params.id, req.utilisateur));
}
