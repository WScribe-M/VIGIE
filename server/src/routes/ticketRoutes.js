import { Router } from 'express';
import {
  attribuer,
  commenter,
  creer,
  creerIssue,
  demandes,
  estimer,
  file,
  gestionnaires,
  lire,
  lister,
  modifierDomaine,
  modifierStatut,
  noter,
  prendre,
  principauxPossibles,
  rattacher,
  rejoindre,
  requalifier,
  rouvrir,
  similaires,
  suivi,
  telechargerPieceJointe,
} from '../controllers/ticketController.js';
import { autoriser } from '../middlewares/auth.js';
import { recevoirPiecesJointes } from '../services/pieceJointeService.js';

export const ticketRoutes = Router();

// Tout utilisateur connecté ; le LECTEUR est bloqué en écriture par ROUTES_PROTEGEES (app.js)
// VIGIE-35 : création JSON ou multipart avec pièces jointes.
ticketRoutes.post('/', recevoirPiecesJointes, creer);
ticketRoutes.get('/', lister);
// Avant '/:id', sinon « estimation » serait lu comme un identifiant de ticket
ticketRoutes.get('/estimation', estimer);
// « À traiter » du technicien (VIGIE-31), elle aussi avant '/:id'
ticketRoutes.get('/ma-file', autoriser('GESTIONNAIRE', 'ADMIN'), file);
// « Mes demandes » du client (VIGIE-18), elle aussi avant '/:id'
ticketRoutes.get('/mes-demandes', autoriser('CLIENT'), demandes);
// Suggestions de doublons pendant la saisie du titre (VIGIE-15), elle aussi avant '/:id'.
// Réservée au CLIENT, qui déclare ses incidents : le support voit déjà tous les tickets.
ticketRoutes.get('/similaires', autoriser('CLIENT'), similaires);
// Gestionnaires actifs proposés pour l'attribution (VIGIE-29), elle aussi avant '/:id'
// Le LECTEUR la lit aussi : elle alimente le filtre « Technicien » de la liste (VIGIE-6)
ticketRoutes.get('/gestionnaires', autoriser('GESTIONNAIRE', 'ADMIN', 'LECTEUR'), gestionnaires);
ticketRoutes.get('/:id', lire);
// Position dans la file et estimation de prise en charge (VIGIE-41) : quiconque voit le ticket ;
// le service répond 404 pour un ticket inexistant ou invisible (peutVoirTicket)
ticketRoutes.get('/:id/suivi', suivi);
// VIGIE-35 : le service vérifie les droits avant tout accès au fichier.
ticketRoutes.get('/:id/pieces-jointes/:pieceJointeId', telechargerPieceJointe);

// « Je suis aussi concerné » (VIGIE-15) : le client connecté devient suiveur du ticket
ticketRoutes.post('/:id/suiveurs', autoriser('CLIENT'), rejoindre);

// Le support corrige le domaine (ticket « Autre », mauvais service choisi)
ticketRoutes.patch('/:id/domaine', autoriser('GESTIONNAIRE', 'ADMIN'), modifierDomaine);

// Cycle de vie (VIGIE-7) : tout le support fait avancer un ticket (une seule équipe), chaque
// action est tracée dans l'historique avec son auteur
ticketRoutes.post('/:id/prise-en-charge', autoriser('GESTIONNAIRE', 'ADMIN'), prendre);
ticketRoutes.patch('/:id/statut', autoriser('GESTIONNAIRE', 'ADMIN'), modifierStatut);

// Réouverture d'un ticket terminé (VIGIE-30) : contestation par le demandeur dans les 15 jours, ou
// réouverture par le support. Le service vérifie le demandeur et le délai ; le LECTEUR est bloqué
// en écriture par ROUTES_PROTEGEES (app.js)
ticketRoutes.post('/:id/reouverture', autoriser('CLIENT', 'GESTIONNAIRE', 'ADMIN'), rouvrir);

// Note de satisfaction d'un ticket terminé (VIGIE-25) : le demandeur seul, qui est un CLIENT ;
// le service vérifie qu'il est bien le demandeur. PUT : noter une seconde fois remplace la note
ticketRoutes.put('/:id/satisfaction', autoriser('CLIENT'), noter);

// Doublon marqué par le support (VIGIE-16) : tickets ouverts proposés comme principal, puis
// rattachement. Le support seul : le client, lui, se déclare concerné à la saisie (VIGIE-15)
ticketRoutes.get('/:id/principaux', autoriser('GESTIONNAIRE', 'ADMIN'), principauxPossibles);
ticketRoutes.post('/:id/doublon', autoriser('GESTIONNAIRE', 'ADMIN'), rattacher);

// Issue Jira pour l'équipe de développement (VIGIE-54) : le support seul, jamais le client ni le
// LECTEUR ; le service vérifie la configuration, le ticket (ouvert, sans issue) puis appelle Jira
ticketRoutes.post('/:id/jira', autoriser('GESTIONNAIRE', 'ADMIN'), creerIssue);

// Requalification de la priorité (VIGIE-5) : le support seul, jamais le demandeur
ticketRoutes.patch('/:id/priorite', autoriser('GESTIONNAIRE', 'ADMIN'), requalifier);

// Attribution à un technicien (VIGIE-29). Le responsable DSI a le rôle GESTIONNAIRE (cadrage §2) :
// comme pour le cycle de vie, tout le support peut attribuer ou réattribuer un ticket
ticketRoutes.patch('/:id/technicien', autoriser('GESTIONNAIRE', 'ADMIN'), attribuer);

// Commentaires (VIGIE-29) : le demandeur, les suiveurs et le support, sur les tickets qu'ils voient.
// Le LECTEUR est déjà bloqué en écriture par ROUTES_PROTEGEES (app.js)
ticketRoutes.post('/:id/commentaires', autoriser('CLIENT', 'GESTIONNAIRE', 'ADMIN'), commenter);
