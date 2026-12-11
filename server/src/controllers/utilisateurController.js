import {
  creerUtilisateur,
  listerUtilisateurs,
  modifierUtilisateur,
  rechercherDemandeurs,
  chercherCollegues,
} from '../services/utilisateurService.js';

// Administration des utilisateurs (VIGIE-37) ; l'auteur vient du jeton (req.utilisateur)

export async function lister(req, res) {
  res.json(await listerUtilisateurs());
}

export async function creer(req, res) {
  res.status(201).json(await creerUtilisateur(req.body));
}

export async function modifier(req, res) {
  res.json(await modifierUtilisateur(req.params.id, req.body, req.utilisateur));
}

// Annuaire des demandeurs pour le support (VIGIE-14)
export async function rechercher(req, res) {
  res.json(await rechercherDemandeurs(req.query.q ?? ''));
}

export async function rechercherCollegues(req, res) {
  res.json(await chercherCollegues(req.query.q ?? '', req.utilisateur.id));
}
