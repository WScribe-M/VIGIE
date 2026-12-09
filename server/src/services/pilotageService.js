import { config } from '../config/env.js';
import { CANAUX, DOMAINES, STATUTS } from '../models/constantes.js';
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

// Même définition du retard pour les compteurs et le taux de retard (VIGIE-34)
function filtreEnRetard(maintenant) {
  return { statut: { $nin: STATUTS_HORS_RETARD }, echeanceSla: { $lte: maintenant } };
}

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
    modele.countDocuments(filtreEnRetard(maintenant)),
  ]);
  return {
    ...construireCompteursPilotage(groupes, enRetard),
    misAJourLe: maintenant.toISOString(),
  };
}

// Indicateurs de qualité du support (VIGIE-34, cadrage 9.10) : taux de retard, de requalification et
// de réouverture, canal d'origine, doublons évités, satisfaction. Tout est calculé par MongoDB.

// Un seul $group sur toute la collection : chaque indicateur est une somme conditionnelle.
// « historique.champ » : tableau des champs tracés, pour savoir si une entrée d'un type existe.
// `filtreVisibilite` : tickets visibles de l'utilisateur (filtreTicketsVisibles), comme les délais.
export function pipelineQualite(filtreVisibilite = {}) {
  const compter = (condition) => ({ $sum: { $cond: [condition, 1, 0] } });
  return [
    { $match: filtreVisibilite },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        // Requalifié = au moins une entrée « priorite » dans l'historique (VIGIE-5)
        requalifies: compter({ $in: ['priorite', '$historique.champ'] }),
        // Un ticket rouvert n'est plus TERMINE : le dénominateur compte les tickets terminés
        // et ceux qui l'ont été avant d'être rouverts (VIGIE-30, nbReouvertures)
        termines: compter({
          $or: [{ $eq: ['$statut', 'TERMINE'] }, { $gt: ['$nbReouvertures', 0] }],
        }),
        reouverts: compter({ $gt: ['$nbReouvertures', 0] }),
        // Doublon évité = une entrée « concerne » (« Je suis aussi concerné », VIGIE-15).
        // Le doublon marqué par le support (« doublon », VIGIE-16) n'est pas évité : le ticket existe.
        doublonsEvites: {
          $sum: {
            $size: {
              $filter: {
                input: '$historique',
                cond: { $eq: ['$$this.champ', 'concerne'] },
              },
            },
          },
        },
        // $avg ignore les tickets sans note
        satisfactionMoyenne: { $avg: '$satisfaction' },
        nbAvis: compter({ $gte: ['$satisfaction', 1] }),
      },
    },
  ];
}

// Les tickets créés avant VIGIE-14 n'ont pas de champ canal en base (le défaut de Mongoose ne
// s'applique pas à une agrégation) : ils viennent de l'application, comme le défaut du schéma.
export function pipelineCanaux(filtreVisibilite = {}) {
  return [
    { $match: filtreVisibilite },
    { $group: { _id: { $ifNull: ['$canal', 'APPLICATION'] }, nbTickets: { $sum: 1 } } },
  ];
}

// Pourcentage entier (« 12 % ») ; null sans dénominateur, car 0 % voudrait dire « aucun problème »
export function pourcentage(nombre, total) {
  return total > 0 ? Math.round((nombre / total) * 100) : null;
}

// Mise en forme pure : tous les canaux de constantes.js, dans cet ordre, même à zéro.
export function mettreEnFormeQualite(global = {}, groupesCanaux = [], retard = {}) {
  const {
    total = 0,
    requalifies = 0,
    termines = 0,
    reouverts = 0,
    doublonsEvites = 0,
    satisfactionMoyenne = null,
    nbAvis = 0,
  } = global;
  const { enRetard = 0, ouverts = 0 } = retard;
  const parCanal = new Map(groupesCanaux.map((groupe) => [groupe._id, groupe.nbTickets]));

  return {
    total,
    retard: { enRetard, ouverts, taux: pourcentage(enRetard, ouverts) },
    requalification: { nbTickets: requalifies, total, taux: pourcentage(requalifies, total) },
    reouverture: { nbTickets: reouverts, termines, taux: pourcentage(reouverts, termines) },
    canaux: CANAUX.map((canal) => ({ canal, nbTickets: parCanal.get(canal) ?? 0 })),
    doublonsEvites,
    // Une décimale (« 4,6/5 ») ; null tant que personne n'a noté
    satisfaction: {
      moyenne: nbAvis > 0 ? Math.round(satisfactionMoyenne * 10) / 10 : null,
      nbAvis,
    },
  };
}

export async function indicateursQualite(utilisateur, modele = Ticket) {
  const visibles = filtreTicketsVisibles(utilisateur);
  const [[global], canaux, enRetard, ouverts] = await Promise.all([
    modele.aggregate(pipelineQualite(visibles)),
    modele.aggregate(pipelineCanaux(visibles)),
    modele.countDocuments({ ...filtreEnRetard(new Date()), ...visibles }),
    modele.countDocuments({ ...visibles, statut: { $nin: ['TERMINE', 'ABANDONNE'] } }),
  ]);
  return mettreEnFormeQualite(global, canaux, { enRetard, ouverts });
}
