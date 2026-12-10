import { Router } from 'express';
import {
  compteurs,
  delais,
  qualite,
  requalifications,
  volumetrie,
} from '../controllers/pilotageController.js';
import { autoriser } from '../middlewares/auth.js';

export const pilotageRoutes = Router();

// Le Pilotage est ouvert aux rôles qui le voient dans leur menu (client/src/auth/roles.js,
// fiche 09) et dans la room Socket.io « pilotage » : jamais au CLIENT.
const ROLES_PILOTAGE = ['GESTIONNAIRE', 'ADMIN', 'LECTEUR'];

// Délais moyens par domaine technique (VIGIE-24)
pilotageRoutes.get('/delais', autoriser(...ROLES_PILOTAGE), delais);

// VIGIE-32 : mêmes droits que les délais de VIGIE-24.
pilotageRoutes.get('/compteurs', autoriser(...ROLES_PILOTAGE), compteurs);

// VIGIE-34 : indicateurs de qualité, mêmes droits.
pilotageRoutes.get('/qualite', autoriser(...ROLES_PILOTAGE), qualite);

// VIGIE-33 : volumétrie et charge, mêmes droits.
pilotageRoutes.get('/volumetrie', autoriser(...ROLES_PILOTAGE), volumetrie);

// VIGIE-26 : requalifications par demandeur, mêmes droits.
pilotageRoutes.get('/requalifications', autoriser(...ROLES_PILOTAGE), requalifications);
