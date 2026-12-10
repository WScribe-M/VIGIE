import { Router } from 'express';

import {
  ajouterService,
  changerEtat,
  lireEtatServices,
  lirePannesProbables,
  listerServicesAdmin,
  listerServicesPublics,
  mettreAJourService,
} from '../controllers/serviceController.js';

import { autoriser } from '../middlewares/auth.js';

export const serviceRoutes = Router();

// Catalogue des services pour les utilisateurs connectés.
serviceRoutes.get('/', listerServicesPublics);

// État des services (VIGIE-42, cadrage 9.8) : lecture pour tous les connectés, avant '/:id'.
serviceRoutes.get('/etat', lireEtatServices);
// Pannes probables détectées (rafale de tickets), pas encore confirmées : le support seul.
serviceRoutes.get('/pannes', autoriser('GESTIONNAIRE', 'ADMIN'), lirePannesProbables);
// Confirmer une perturbation ou déclarer le service rétabli : le support seul (le LECTEUR est
// déjà bloqué en écriture par ROUTES_PROTEGEES, app.js).
serviceRoutes.patch('/:id/etat', autoriser('GESTIONNAIRE', 'ADMIN'), changerEtat);

// Administration : rôle ADMIN obligatoire.
serviceRoutes.get('/admin', autoriser('ADMIN'), listerServicesAdmin);

serviceRoutes.post('/', autoriser('ADMIN'), ajouterService);

serviceRoutes.patch('/:id', autoriser('ADMIN'), mettreAJourService);
