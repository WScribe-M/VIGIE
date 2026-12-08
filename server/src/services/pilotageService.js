import { DOMAINES } from '../models/constantes.js';
import { Ticket } from '../models/Ticket.js';
import { filtreTicketsVisibles } from './visibiliteService.js';

// Statistiques du Pilotage (VIGIE-24) : délais moyens de traitement par domaine technique.
// Décisions du 19/11 (cadrage 9.10) :
// - prise en charge = datePriseEnCharge − createdAt, pour tout ticket déjà pris en charge
//   (un ticket encore NOUVEAU n'a pas de délai de prise en charge : il est ignoré) ;
// - résolution = dateCloture − createdAt, uniquement pour les tickets TERMINE : dateCloture est
//   aussi remplie pour ABANDONNE (abandon, doublon), qui ne sont pas des résolutions.
// Les durées sont calendaires (dates enregistrées), et non en heures ouvrées comme le SLA.

const MS_PAR_MINUTE = 60 * 1000;

// Pipeline commun aux deux délais : $match (tickets concernés), $group (moyenne par domaine),
// $sort (ordre stable des domaines). La moyenne est calculée par MongoDB, en millisecondes.
function pipelineDelai(filtre, debut, fin) {
  return [
    { $match: filtre },
    {
      $group: {
        _id: '$domaine',
        moyenneMs: { $avg: { $subtract: [fin, debut] } },
        nbTickets: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ];
}

// Temps de prise en charge : NOUVEAU → EN_COURS (datePriseEnCharge, posée à la prise en charge)
export function pipelinePriseEnCharge(filtreVisibilite = {}) {
  return pipelineDelai(
    { ...filtreVisibilite, datePriseEnCharge: { $ne: null } },
    '$createdAt',
    '$datePriseEnCharge',
  );
}

// Temps de résolution : création → clôture, tickets TERMINE seulement
export function pipelineResolution(filtreVisibilite = {}) {
  return pipelineDelai(
    { ...filtreVisibilite, statut: 'TERMINE', dateCloture: { $ne: null } },
    '$createdAt',
    '$dateCloture',
  );
}

// Un délai lisible par le client : moyenne en minutes arrondies et nombre de tickets comptés.
// Sans ticket, la moyenne vaut null (et non 0, qui voudrait dire « traité instantanément »).
function delai(groupe) {
  if (!groupe) return { moyenneMinutes: null, nbTickets: 0 };
  return {
    moyenneMinutes: Math.round(groupe.moyenneMs / MS_PAR_MINUTE),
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
