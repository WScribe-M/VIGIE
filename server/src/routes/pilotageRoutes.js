import { Router } from 'express';
import { delais } from '../controllers/pilotageController.js';
import { autoriser } from '../middlewares/auth.js';

export const pilotageRoutes = Router();

// Le Pilotage est ouvert aux rôles qui le voient dans leur menu (client/src/auth/roles.js,
// fiche 09) et dans la room Socket.io « pilotage » : jamais au CLIENT.
const ROLES_PILOTAGE = ['GESTIONNAIRE', 'ADMIN', 'LECTEUR'];

// Délais moyens par domaine technique (VIGIE-24)
pilotageRoutes.get('/delais', autoriser(...ROLES_PILOTAGE), delais);
