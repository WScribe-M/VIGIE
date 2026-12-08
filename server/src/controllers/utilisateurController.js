import {
  creerUtilisateur,
  listerUtilisateurs,
  modifierUtilisateur,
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
