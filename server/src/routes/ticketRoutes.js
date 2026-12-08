import { Router } from 'express';
import {
  attribuer,
  commenter,
  creer,
  estimer,
  file,
  gestionnaires,
  lire,
  lister,
  modifierDomaine,
  modifierStatut,
  prendre,
  principauxPossibles,
  rattacher,
  rejoindre,
  requalifier,
  rouvrir,
  similaires,
  telechargerPieceJointe,
} from '../controllers/ticketController.js';
import { autoriser } from '../middlewares/auth.js';
import { recevoirPiecesJointes } from '../services/pieceJointeService.js';

export const ticketRoutes = Router();

// Tout utilisateur connecté ; le LECTEUR est bloqué en écriture par ROUTES_PROTEGEES (app.js).
// VIGIE-35 : Multer traite les fichiers envoyés en multipart/form-data.
// Une création sans pièces jointes reste possible.
ticketRoutes.post('/', recevoirPiecesJointes, creer);
ticketRoutes.get('/', lister);

// Avant '/:id', sinon « estimation » serait lu comme un identifiant de ticket.
ticketRoutes.get('/estimation', estimer);

// « À traiter » du technicien (VIGIE-31), elle aussi avant '/:id'.
ticketRoutes.get('/ma-file', autoriser('GESTIONNAIRE', 'ADMIN'), file);

// Suggestions de doublons pendant la saisie du titre (VIGIE-15), elles aussi avant '/:id'.
// Réservées au CLIENT, qui déclare ses incidents : le support voit déjà tous les tickets.
ticketRoutes.get('/similaires', autoriser('CLIENT'), similaires);

// Gestionnaires actifs proposés pour l'attribution (VIGIE-29), avant '/:id'.
ticketRoutes.get('/gestionnaires', autoriser('GESTIONNAIRE', 'ADMIN', 'LECTEUR'), gestionnaires);

// La visibilité du ticket est vérifiée dans le service.
ticketRoutes.get('/:id', lire);
ticketRoutes.get('/:id/pieces-jointes/:pieceJointeId', telechargerPieceJointe);

// « Je suis aussi concerné » (VIGIE-15) : le client devient suiveur du ticket.
ticketRoutes.post('/:id/suiveurs', autoriser('CLIENT'), rejoindre);

// Le support corrige le domaine (ticket « Autre », mauvais service choisi).
ticketRoutes.patch('/:id/domaine', autoriser('GESTIONNAIRE', 'ADMIN'), modifierDomaine);

// Cycle de vie (VIGIE-7) : tout le support peut agir.
// Les changements sont enregistrés avec leur auteur dans l'historique.
ticketRoutes.post('/:id/prise-en-charge', autoriser('GESTIONNAIRE', 'ADMIN'), prendre);
ticketRoutes.patch('/:id/statut', autoriser('GESTIONNAIRE', 'ADMIN'), modifierStatut);

// Réouverture d'un ticket terminé (VIGIE-30) : contestation par le demandeur dans les 15 jours, ou
// réouverture par le support. Le service vérifie le demandeur et le délai ; le LECTEUR est bloqué
// en écriture par ROUTES_PROTEGEES (app.js)
// Doublon marqué par le support (VIGIE-16) : tickets ouverts proposés comme principal, puis
// rattachement. Le support seul : le client, lui, se déclare concerné à la saisie (VIGIE-15)
ticketRoutes.get('/:id/principaux', autoriser('GESTIONNAIRE', 'ADMIN'), principauxPossibles);
ticketRoutes.post('/:id/doublon', autoriser('GESTIONNAIRE', 'ADMIN'), rattacher);

// Requalification de la priorité (VIGIE-5) : le support seul, jamais le demandeur
ticketRoutes.patch('/:id/priorite', autoriser('GESTIONNAIRE', 'ADMIN'), requalifier);

// Contestation du demandeur et réouverture par le support (VIGIE-30).
ticketRoutes.post('/:id/reouverture', autoriser('CLIENT', 'GESTIONNAIRE', 'ADMIN'), rouvrir);

// Attribution (VIGIE-29) : tout le support peut choisir un gestionnaire actif.
ticketRoutes.patch('/:id/technicien', autoriser('GESTIONNAIRE', 'ADMIN'), attribuer);

// Commentaires publics (VIGIE-29) : accessibles aux personnes autorisées.
// Le LECTEUR reste en lecture seule.
ticketRoutes.post('/:id/commentaires', autoriser('CLIENT', 'GESTIONNAIRE', 'ADMIN'), commenter);
