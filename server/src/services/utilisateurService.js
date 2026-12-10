import mongoose from 'mongoose';
import { ROLES } from '../models/constantes.js';
import { Ticket, User } from '../models/index.js';
import {
  deconnecterUtilisateur,
  emettre,
  ROOM_ADMINISTRATION,
  ROOM_PILOTAGE,
  utilisateursEnLigne,
} from '../socket/index.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';
import { motifSansAccent } from './doublonService.js';
import { hacherMotDePasse } from './authService.js';
import { STATUTS_CLOS } from './statutService.js';

// Administration des utilisateurs et des rôles (VIGIE-37, fiche 12) : réservée à l'ADMIN (routes).
// Les règles sont dans des fonctions pures (validerUtilisateur, verifierModification), testées
// sans base de données.

const NOM_MAX = 60;
const EMAIL_MAX = 120;
// 8 caractères au moins, comme le script creerUtilisateur ; bcrypt ignore tout au-delà de 72 octets
const MOT_DE_PASSE_MIN = 8;
const MOT_DE_PASSE_MAX = 72;
const FORMAT_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Jamais le mot de passe (select: false dans le modèle, et absent de cette liste)
const CHAMPS_UTILISATEUR = 'prenom nom email role actif derniereConnexion';

function texte(valeur, libelle, max) {
  if (typeof valeur !== 'string' || !valeur.trim()) {
    throw new ErreurHttp(400, `${libelle} obligatoire`);
  }
  const propre = valeur.trim();
  if (propre.length > max) {
    throw new ErreurHttp(400, `${libelle} : ${max} caractères au maximum`);
  }
  return propre;
}

// Données d'un formulaire « Ajouter » (creation) ou « Modifier » (seulement les champs envoyés).
// Renvoie les champs à enregistrer ; tout autre champ reçu est ignoré (le mot de passe ne se
// change pas ici, ni la date de dernière connexion).
export function validerUtilisateur(donnees, { creation = false } = {}) {
  if (!donnees || typeof donnees !== 'object' || Array.isArray(donnees)) {
    throw new ErreurHttp(400, 'Données invalides');
  }
  const champs = {};
  const present = (cle) => creation || donnees[cle] !== undefined;

  if (present('prenom')) champs.prenom = texte(donnees.prenom, 'Prénom', NOM_MAX);
  if (present('nom')) champs.nom = texte(donnees.nom, 'Nom', NOM_MAX);
  if (present('email')) {
    const email = texte(donnees.email, 'E-mail', EMAIL_MAX).toLowerCase();
    if (!FORMAT_EMAIL.test(email)) throw new ErreurHttp(400, 'E-mail invalide');
    champs.email = email;
  }
  if (present('role')) {
    if (!ROLES.includes(donnees.role)) throw new ErreurHttp(400, 'Rôle invalide');
    champs.role = donnees.role;
  }
  if (!creation && donnees.actif !== undefined) {
    if (typeof donnees.actif !== 'boolean') throw new ErreurHttp(400, 'État invalide');
    champs.actif = donnees.actif;
  }
  if (creation) {
    const { motDePasse } = donnees;
    if (typeof motDePasse !== 'string' || motDePasse.length < MOT_DE_PASSE_MIN) {
      throw new ErreurHttp(
        400,
        `Mot de passe provisoire : ${MOT_DE_PASSE_MIN} caractères au minimum`,
      );
    }
    if (motDePasse.length > MOT_DE_PASSE_MAX) {
      throw new ErreurHttp(
        400,
        `Mot de passe provisoire : ${MOT_DE_PASSE_MAX} caractères au maximum`,
      );
    }
    champs.motDePasse = motDePasse;
  }
  if (!Object.keys(champs).length) {
    throw new ErreurHttp(400, 'Aucune modification');
  }
  return champs;
}

// Un administrateur ne se retire pas lui-même ses droits (critère de VIGIE-37) : ni son rôle
// ADMIN, ni son compte. Sans cette règle, le dernier ADMIN pourrait bloquer l'administration.
export function verifierModification(cibleId, champs, auteur) {
  if (String(cibleId) !== String(auteur.id)) return;
  if (champs.role !== undefined && champs.role !== 'ADMIN') {
    throw new ErreurHttp(400, 'Vous ne pouvez pas retirer votre propre rôle Administrateur');
  }
  if (champs.actif === false) {
    throw new ErreurHttp(400, 'Vous ne pouvez pas désactiver votre propre compte');
  }
}

// Une ligne du tableau « Utilisateurs »
export function ligneUtilisateur(utilisateur, { enLigne = false, ticketsOuverts = 0 } = {}) {
  return {
    _id: String(utilisateur._id),
    prenom: utilisateur.prenom,
    nom: utilisateur.nom,
    email: utilisateur.email,
    role: utilisateur.role,
    actif: utilisateur.actif,
    derniereConnexion: utilisateur.derniereConnexion ?? null,
    enLigne,
    // Tickets ouverts dont la personne est demandeur : cités avant une désactivation (fiche 12)
    ticketsOuverts,
  };
}

// L'index unique de l'e-mail refuse un doublon : on le traduit en 409 plutôt qu'en 500
function emailDejaPris(erreur) {
  if (erreur?.code === 11000) {
    return new ErreurHttp(409, 'Un compte utilise déjà cet e-mail');
  }
  return erreur;
}

// Les autres administrateurs voient la liste se mettre à jour (room « administration »)
function signaler(id) {
  // Le Pilotage aussi : la charge liste les gestionnaires actifs (VIGIE-33)
  emettre([ROOM_ADMINISTRATION, ROOM_PILOTAGE], 'utilisateur:modifie', { _id: String(id) });
}

export async function listerUtilisateurs() {
  const [utilisateurs, ouverts, connectes] = await Promise.all([
    User.find().select(CHAMPS_UTILISATEUR).sort({ nom: 1, prenom: 1 }).lean(),
    // Un seul passage sur les tickets ouverts, compté par demandeur
    Ticket.aggregate([
      { $match: { statut: { $nin: STATUTS_CLOS } } },
      { $group: { _id: '$demandeur', total: { $sum: 1 } } },
    ]),
    utilisateursEnLigne(),
  ]);
  const parDemandeur = new Map(ouverts.map(({ _id, total }) => [String(_id), total]));
  return utilisateurs.map((utilisateur) =>
    ligneUtilisateur(utilisateur, {
      enLigne: connectes.has(String(utilisateur._id)),
      ticketsOuverts: parDemandeur.get(String(utilisateur._id)) ?? 0,
    }),
  );
}

// L'ADMIN donne un mot de passe provisoire (pas encore d'e-mail d'invitation : VIGIE-22)
export async function creerUtilisateur(donnees) {
  const { motDePasse, ...champs } = validerUtilisateur(donnees, { creation: true });
  let utilisateur;
  try {
    utilisateur = await User.create({
      ...champs,
      actif: true,
      motDePasse: await hacherMotDePasse(motDePasse),
    });
  } catch (erreur) {
    throw emailDejaPris(erreur);
  }
  signaler(utilisateur._id);
  return ligneUtilisateur(utilisateur);
}

export async function modifierUtilisateur(id, donnees, auteur) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Utilisateur introuvable');
  }
  const champs = validerUtilisateur(donnees);
  verifierModification(id, champs, auteur);

  let utilisateur;
  try {
    utilisateur = await User.findByIdAndUpdate(
      id,
      { $set: champs },
      { returnDocument: 'after', runValidators: true },
    )
      .select(CHAMPS_UTILISATEUR)
      .lean();
  } catch (erreur) {
    throw emailDejaPris(erreur);
  }
  if (!utilisateur) {
    throw new ErreurHttp(404, 'Utilisateur introuvable');
  }
  // Rôle changé ou compte désactivé : on coupe ses connexions en direct. À la reconnexion, le
  // serveur relit le compte (authSocket) : un compte désactivé est refusé, un nouveau rôle oblige
  // à renouveler le jeton, qui porte alors ce rôle.
  if (champs.role !== undefined || champs.actif === false) {
    deconnecterUtilisateur(id);
  }
  signaler(id);
  return ligneUtilisateur(utilisateur);
}

// Annuaire pour choisir le demandeur d'un ticket créé pour un tiers (VIGIE-14, fiche 04).
// Réservé au support. On ne renvoie que ce qui sert à reconnaître la personne : jamais l'e-mail ni
// le mot de passe.
const RECHERCHE_MIN = 2;
const RECHERCHE_MAX = 100;
const RESULTATS_MAX = 8;

// Filtre MongoDB : comptes CLIENT actifs dont le nom ou le prénom contient chaque mot saisi
// (« lea mar » comme « léa mar » trouve Léa Martin : sans tenir compte des accents). Pure, pour être testée sans base de données.
export function filtreRecherche(q) {
  if (typeof q !== 'string') {
    throw new ErreurHttp(400, 'Recherche invalide');
  }
  const mots = q.trim().split(/\s+/).filter(Boolean);
  if (mots.join(' ').length < RECHERCHE_MIN) {
    throw new ErreurHttp(400, `Recherche : ${RECHERCHE_MIN} caractères au minimum`);
  }
  if (q.length > RECHERCHE_MAX) {
    throw new ErreurHttp(400, `Recherche : ${RECHERCHE_MAX} caractères au maximum`);
  }
  return {
    // Seuls les clients déclarent des incidents : on ne crée pas un ticket au nom d'un collègue du support
    role: 'CLIENT',
    actif: true,
    $and: mots.map((mot) => ({
      $or: [{ nom: motifSansAccent(mot) }, { prenom: motifSansAccent(mot) }],
    })),
  };
}

// VIGIE-28 : meme regle de recherche que pour un demandeur, mais sans statistiques
// de tickets et sans retourner l'adresse e-mail. Exclut le compte connecte.
export async function chercherCollegues(
  q,
  moiId,
  { chercher = (filtre) => User.find(filtre) } = {},
) {
  const filtre = { ...filtreRecherche(q), _id: { $ne: moiId } };
  return chercher(filtre)
    .select('_id prenom nom')
    .sort({ nom: 1, prenom: 1 })
    .limit(RESULTATS_MAX)
    .lean();
}

export async function rechercherDemandeurs(q) {
  const personnes = await User.find(filtreRecherche(q))
    .select('nom prenom role')
    .sort({ nom: 1, prenom: 1 })
    .limit(RESULTATS_MAX)
    .lean();
  // « 3 tickets ouverts » : aide à reconnaître la bonne personne (homonymes). Index sur demandeur.
  return Promise.all(
    personnes.map(async (personne) => ({
      ...personne,
      ticketsOuverts: await Ticket.countDocuments({
        demandeur: personne._id,
        statut: { $nin: STATUTS_CLOS },
      }),
    })),
  );
}
