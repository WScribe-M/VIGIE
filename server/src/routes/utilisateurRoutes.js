import { Router } from 'express';
import {
  creer,
  lister,
  modifier,
  rechercher,
  rechercherCollegues,
} from '../controllers/utilisateurController.js';
import { autoriser } from '../middlewares/auth.js';

export const utilisateurRoutes = Router();

// Annuaire des demandeurs (VIGIE-14) : le support y cherche le Client pour qui il crée un ticket.
// Déclarée avant le filtre ADMIN ci-dessous, avec ses propres rôles.
utilisateurRoutes.get('/annuaire', autoriser('GESTIONNAIRE', 'ADMIN'), rechercher);
// VIGIE-28 : annuaire minimal des collegues, reserve au CLIENT authentifie.
utilisateurRoutes.get('/collegues', autoriser('CLIENT'), rechercherCollegues);

// Administration des utilisateurs et des rôles (VIGIE-37) : ADMIN seulement, sur les routes suivantes
utilisateurRoutes.use(autoriser('ADMIN'));

utilisateurRoutes.get('/', lister);
utilisateurRoutes.post('/', creer);
// Modifier ou désactiver (actif: false) : pas de suppression, les tickets gardent leurs auteurs
utilisateurRoutes.patch('/:id', modifier);
