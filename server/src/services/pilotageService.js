import { config } from '../config/env.js';
import { DOMAINES, STATUTS } from '../models/constantes.js';
import { Ticket } from '../models/Ticket.js';
import { filtreTicketsVisibles } from './visibiliteService.js';

// Statistiques du Pilotage (VIGIE-24) : délais moyens de traitement par domaine technique.
// Décisions du 19/11 (cadrage 9.10) :
// - prise en charge = datePriseEnCharge − createdAt, pour tout ticket déjà pris en charge
//   (un ticket encore NOUVEAU n'a pas de délai de prise en charge : il est ignoré) ;
// - résolution = dateCloture − createdAt, uniquement pour les tickets TERMINE : dateCloture est
//   aussi remplie pour ABANDONNE (abandon, doublon), qui ne sont pas des résolutions.
// Décision du 08/12 : les durées sont en heures ouvrées, comme le SLA (un ticket créé le vendredi à
// 17 h et pris le lundi à 9 h 30 compte 1 h 30, pas 64 h 30). MongoDB ne sait pas compter des heures
// ouvrées : chaque durée est calculée une fois, à la prise en charge et à la clôture, et enregistrée
// dans le ticket (minutesPriseEnCharge, minutesResolution). Le pipeline n'a plus qu'à en faire la
// moyenne. Les attentes du demandeur restent comptées.

// Pipeline commun aux deux délais : $match (tickets concernés), $group (moyenne par domaine),
// $sort (ordre stable des domaines). La moyenne est calculée par MongoDB, en minutes ouvrées.
function pipelineDelai(filtre, champ) {
  return [
    { $match: { ...filtre, [champ]: { $ne: null } } },
    {
      $group: {
        _id: '$domaine',
        // « $champ » : la valeur du champ dans chaque ticket
        moyenneMinutes: { $avg: `$${champ}` },
        nbTickets: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ];
}

// Temps de prise en charge : NOUVEAU → EN_COURS (datePriseEnCharge, posée à la prise en charge)
export function pipelinePriseEnCharge(filtreVisibilite = {}) {
  return pipelineDelai(filtreVisibilite, 'minutesPriseEnCharge');
}

// Temps de résolution : création → clôture, tickets TERMINE seulement
export function pipelineResolution(filtreVisibilite = {}) {
  return pipelineDelai({ ...filtreVisibilite, statut: 'TERMINE' }, 'minutesResolution');
}

// Un délai lisible par le client : moyenne en minutes arrondies et nombre de tickets comptés.
// Sans ticket, la moyenne vaut null (et non 0, qui voudrait dire « traité instantanément »).
function delai(groupe) {
  if (!groupe) return { moyenneMinutes: null, nbTickets: 0 };
  return {
    moyenneMinutes: Math.round(groupe.moyenneMinutes),
    nbTickets: groupe.nbTickets,
  };
}

// Mise en forme pure (testable sans base) : un élément par domaine de constantes.js, dans cet
// ordre, même sans ticket, pour que le graphique garde toujours les mêmes lignes.
export function mettreEnFormeDelais(groupesPriseEnCharge, groupesResolution) {
  const parDomaine = (groupes) => new Map(groupes.map((groupe) => [groupe._id, groupe]));
  const priseEnCharge = parDomaine(groupesPriseEnCharge);
  const resolution = parDomaine(groupesResolution);

  return {
    domaines: DOMAINES.map((domaine) => ({
      domaine,
      priseEnCharge: delai(priseEnCharge.get(domaine)),
      resolution: delai(resolution.get(domaine)),
    })),
    // Pour écrire « 1 j 3 h » : longueur d'une journée ouvrée, en minutes (comme les alertes SLA)
    minutesParJour: config.sla.fin - config.sla.debut,
  };
}

// Délais moyens par domaine, sur les tickets visibles de l'utilisateur (le support et le LECTEUR
// voient tout : filtre vide). Les deux agrégations sont indépendantes, lancées en parallèle.
export async function calculerDelaisParDomaine(utilisateur, modele = Ticket) {
  const visibles = filtreTicketsVisibles(utilisateur);
  const [priseEnCharge, resolution] = await Promise.all([
    modele.aggregate(pipelinePriseEnCharge(visibles)),
    modele.aggregate(pipelineResolution(visibles)),
  ]);
  return mettreEnFormeDelais(priseEnCharge, resolution);
}

// Statuts exclus du retard : délai suspendu ou ticket clos.
const STATUTS_HORS_RETARD = ['TERMINE', 'ABANDONNE', 'EN_ATTENTE_DEMANDEUR'];

// Compteurs stables : les statuts absents dans l'agrégation valent zéro.
export function construireCompteursPilotage(groupes, enRetard) {
  const parStatut = Object.fromEntries(STATUTS.map((statut) => [statut, 0]));
  for (const groupe of groupes) {
    if (Object.hasOwn(parStatut, groupe._id)) parStatut[groupe._id] = groupe.total;
  }
  const total = Object.values(parStatut).reduce((somme, nombre) => somme + nombre, 0);
  return { total, parStatut, ouverts: total - parStatut.TERMINE - parStatut.ABANDONNE, enRetard };
}

export async function compteursPilotage(maintenant = new Date(), modele = Ticket) {
  const [groupes, enRetard] = await Promise.all([
    modele.aggregate([{ $group: { _id: '$statut', total: { $sum: 1 } } }]),
    modele.countDocuments({
      statut: { $nin: STATUTS_HORS_RETARD },
      echeanceSla: { $lte: maintenant },
    }),
  ]);
  return {
    ...construireCompteursPilotage(groupes, enRetard),
    misAJourLe: maintenant.toISOString(),
  };
}
