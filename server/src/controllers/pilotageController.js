import { calculerDelaisParDomaine, compteursPilotage } from '../services/pilotageService.js';

// Délais moyens de prise en charge et de résolution par domaine (VIGIE-24)
export async function delais(req, res) {
  const resultat = await calculerDelaisParDomaine(req.utilisateur);

  res.status(200).json(resultat);
}

// VIGIE-32 : aucun calcul métier dans la route ni le contrôleur.
export async function compteurs(req, res) {
  res.status(200).json(await compteursPilotage());
}
