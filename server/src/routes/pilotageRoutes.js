import { Router } from 'express';
import { autoriser } from '../middlewares/auth.js';
import { compteursPilotage } from '../services/pilotageService.js';

export const pilotageRoutes = Router();

// VIGIE-32 : compteurs globaux, visibles au support et à la direction (LECTEUR inclus).
pilotageRoutes.get(
  '/compteurs',
  autoriser('GESTIONNAIRE', 'LECTEUR', 'ADMIN'),
  async (req, res) => {
    res.json(await compteursPilotage());
  },
);
