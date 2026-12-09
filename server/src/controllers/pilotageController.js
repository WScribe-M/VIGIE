import {
  calculerDelaisParDomaine,
  compteursPilotage,
  indicateursQualite,
  indicateursVolumetrie,
} from '../services/pilotageService.js';

// Délais moyens de prise en charge et de résolution par domaine (VIGIE-24)
export async function delais(req, res) {
  const resultat = await calculerDelaisParDomaine(req.utilisateur);

  res.status(200).json(resultat);
}

// VIGIE-32 : aucun calcul métier dans la route ni le contrôleur.
export async function compteurs(req, res) {
  res.status(200).json(await compteursPilotage());
}

// Indicateurs de qualité du support (VIGIE-34)
export async function qualite(req, res) {
  res.status(200).json(await indicateursQualite(req.utilisateur));
}

// Volumétrie et charge (VIGIE-33)
export async function volumetrie(req, res) {
  res.status(200).json(await indicateursVolumetrie(req.utilisateur));
}
