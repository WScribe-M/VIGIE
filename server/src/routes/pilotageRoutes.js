import { Router } from 'express';
import { compteurs, delais, qualite } from '../controllers/pilotageController.js';
import { autoriser } from '../middlewares/auth.js';

export const pilotageRoutes = Router();

// Le Pilotage est ouvert aux rôles qui le voient dans leur menu (client/src/auth/roles.js,
// fiche 09) et dans la room Socket.io « pilotage » : jamais au CLIENT.
const ROLES_PILOTAGE = ['GESTIONNAIRE', 'ADMIN', 'LECTEUR'];

// Délais moyens par domaine technique (VIGIE-24)
pilotageRoutes.get('/delais', autoriser(...ROLES_PILOTAGE), delais);

// VIGIE-32 : mêmes droits que les délais de VIGIE-24.
pilotageRoutes.get('/compteurs', autoriser(...ROLES_PILOTAGE), compteurs);

// VIGIE-26 : indicateurs de qualité, mêmes droits.
pilotageRoutes.get('/qualite', autoriser(...ROLES_PILOTAGE), qualite);
