import { Ticket, User } from '../models/index.js';
import { STATUTS_CLOS } from './statutService.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';
import { motifRecherche } from '../utils/recherche.js';

// Annuaire pour choisir le demandeur d'un ticket créé pour un tiers (VIGIE-10, fiche 04).
// Réservé au support. On ne renvoie que ce qui sert à reconnaître la personne : jamais l'e-mail ni
// le mot de passe.
const RECHERCHE_MIN = 2;
const RECHERCHE_MAX = 100;
const RESULTATS_MAX = 8;

// Filtre MongoDB : comptes CLIENT actifs dont le nom ou le prénom contient chaque mot saisi
// (« léa mar » trouve Léa Martin). Pure, pour être testée sans base de données.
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
      $or: [{ nom: motifRecherche(mot) }, { prenom: motifRecherche(mot) }],
    })),
  };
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
