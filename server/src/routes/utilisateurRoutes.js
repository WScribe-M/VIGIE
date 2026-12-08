import { Router } from 'express';
import { creer, lister, modifier } from '../controllers/utilisateurController.js';
import { autoriser } from '../middlewares/auth.js';

export const utilisateurRoutes = Router();

// Administration des utilisateurs et des rôles (VIGIE-37) : ADMIN seulement, sur toutes les routes
utilisateurRoutes.use(autoriser('ADMIN'));

utilisateurRoutes.get('/', lister);
utilisateurRoutes.post('/', creer);
// Modifier ou désactiver (actif: false) : pas de suppression, les tickets gardent leurs auteurs
utilisateurRoutes.patch('/:id', modifier);
