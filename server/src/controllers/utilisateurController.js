import { rechercherDemandeurs } from '../services/utilisateurService.js';

// Recherche du demandeur d'un ticket créé pour un tiers (VIGIE-10)
export async function rechercher(req, res) {
  res.json(await rechercherDemandeurs(req.query.q ?? ''));
}
