import { PRIORITES } from '../models/constantes.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';

// Matrice impact × urgence (cadrage 9.1, VIGIE-5). La priorité n'est jamais saisie par le
// demandeur : il répond à deux questions, le serveur en déduit la priorité.
// Lignes : impact (qui est touché ?). Colonnes : urgence (peut-on continuer à travailler ?).
// Décision du 09/12 : une personne seule bloquée passe en Haute (1 jour ouvré) et non plus en
// Moyenne (3 jours) : quelqu'un qui ne peut plus travailler du tout n'attend pas trois jours.
const MATRICE = {
  FORT: { FAIBLE: 'MOYENNE', MOYENNE: 'HAUTE', HAUTE: 'CRITIQUE' },
  MOYEN: { FAIBLE: 'BASSE', MOYENNE: 'MOYENNE', HAUTE: 'HAUTE' },
  FAIBLE: { FAIBLE: 'BASSE', MOYENNE: 'BASSE', HAUTE: 'HAUTE' },
};

// Impact et urgence doivent avoir été validés (IMPACTS et URGENCES de constantes.js)
export function calculerPriorite(impact, urgence) {
  return MATRICE[impact][urgence];
}

// Requalification par le support (VIGIE-5) : le motif est facultatif depuis la décision du
// 10/12/2026 (il était obligatoire, 10 caractères). La trace dans l'historique (auteur, date,
// ancienne et nouvelle priorité) et l'indicateur de requalifications (VIGIE-26) restent.
// Garde-fou contre un texte démesuré, comme les autres motifs (statutService)
const MOTIF_MAX = 500;

// Vérifie une requalification et renvoie ce qu'il faut enregistrer. `actuelle` : prioriteFinale.
export function verifierRequalification(actuelle, donnees) {
  const { priorite, motif } = donnees ?? {};
  if (!PRIORITES.includes(priorite)) {
    throw new ErreurHttp(400, 'Priorité invalide');
  }
  if (priorite === actuelle) {
    throw new ErreurHttp(400, 'Le ticket a déjà cette priorité');
  }
  if (motif !== undefined && motif !== null && typeof motif !== 'string') {
    throw new ErreurHttp(400, 'Motif : texte attendu');
  }
  const propre = (motif ?? '').trim();
  if (propre.length > MOTIF_MAX) {
    throw new ErreurHttp(400, `Motif : ${MOTIF_MAX} caractères au maximum`);
  }
  // Sans motif, l'entrée d'historique n'en a pas (undefined n'est pas enregistré)
  return { priorite, motif: propre || undefined };
}
