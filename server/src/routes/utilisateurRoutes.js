import { Router } from 'express';
import { rechercher } from '../controllers/utilisateurController.js';
import { autoriser } from '../middlewares/auth.js';

export const utilisateurRoutes = Router();

// Annuaire des demandeurs : le support seul (le LECTEUR ne crée pas de ticket)
utilisateurRoutes.get('/', autoriser('GESTIONNAIRE', 'ADMIN'), rechercher);
