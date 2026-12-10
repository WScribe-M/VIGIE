import { config } from '../config/env.js';
import {
  CANAUX,
  DOMAINES,
  PRIORITES,
  ROLE_GESTIONNAIRE,
  STATUT_TERMINE,
  STATUTS,
  STATUTS_EN_CHARGE,
} from '../models/constantes.js';
import { Service } from '../models/Service.js';
import { Ticket } from '../models/Ticket.js';
import { User } from '../models/User.js';
import { STATUTS_CLOS } from './statutService.js';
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
  return pipelineDelai({ ...filtreVisibilite, statut: STATUT_TERMINE }, 'minutesResolution');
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
const STATUTS_HORS_RETARD = [...STATUTS_CLOS, 'EN_ATTENTE_DEMANDEUR'];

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
          $or: [{ $eq: ['$statut', STATUT_TERMINE] }, { $gt: ['$nbReouvertures', 0] }],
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
    modele.countDocuments({ ...visibles, statut: { $nin: STATUTS_CLOS } }),
  ]);
  return mettreEnFormeQualite(global, canaux, { enRetard, ouverts });
}

// Volumétrie et charge (VIGIE-33, cadrage 9.10) : services les plus touchés, répartition par priorité
// et par domaine, évolution hebdomadaire, charge par gestionnaire. Sans sélecteur de période (décision
// de l'équipe) : les répartitions portent sur tous les tickets, l'évolution sur les 8 dernières semaines.

export const FUSEAU = 'Europe/Paris';
export const NB_SEMAINES = 8;
export const NB_SERVICES = 5;

const JOUR = 86_400_000;

// Nombre de tickets par valeur d'un champ (priorité, domaine, service)
function pipelineRepartition(champ, filtreVisibilite) {
  return [{ $match: filtreVisibilite }, { $group: { _id: `$${champ}`, nbTickets: { $sum: 1 } } }];
}

export function pipelinePriorites(filtreVisibilite = {}) {
  return pipelineRepartition('prioriteFinale', filtreVisibilite);
}

export function pipelineDomaines(filtreVisibilite = {}) {
  return pipelineRepartition('domaine', filtreVisibilite);
}

// Top des services : le tri secondaire sur _id rend l'ordre stable en cas d'égalité
export function pipelineServices(filtreVisibilite = {}) {
  return [
    ...pipelineRepartition('service', filtreVisibilite),
    { $sort: { nbTickets: -1, _id: 1 } },
    { $limit: NB_SERVICES },
  ];
}

// Charge : tickets en charge par technicien. Les gestionnaires sans ticket sont ajoutés à la mise
// en forme, car un technicien libre est justement ce que le responsable cherche.
export function pipelineCharge(filtreVisibilite = {}) {
  return [
    {
      $match: {
        ...filtreVisibilite,
        statut: { $in: STATUTS_EN_CHARGE },
        technicien: { $ne: null },
      },
    },
    { $group: { _id: '$technicien', nbTickets: { $sum: 1 } } },
  ];
}

// Semaines ISO (lundi à dimanche) en heure de Paris, de la plus ancienne à la semaine en cours :
// { cle: '2026-W49', numero: 49, debut: '2026-11-30' }. Calcul sur la date civile, en UTC, pour que
// le passage à l'heure d'hiver ne décale jamais une semaine.
export function semainesRecentes(maintenant = new Date(), nombre = NB_SEMAINES) {
  const parties = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: FUSEAU,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(maintenant)
      .map(({ type, value }) => [type, Number(value)]),
  );
  const aujourdhui = Date.UTC(parties.year, parties.month - 1, parties.day);

  return Array.from({ length: nombre }, (_, i) => {
    const date = new Date(aujourdhui - (nombre - 1 - i) * 7 * JOUR);
    const jourIso = date.getUTCDay() === 0 ? 7 : date.getUTCDay();
    const lundi = new Date(date.getTime() - (jourIso - 1) * JOUR);
    // Le jeudi donne l'année ISO ; la semaine est le rang de ce jeudi dans l'année
    const jeudi = new Date(lundi.getTime() + 3 * JOUR);
    const anneeIso = jeudi.getUTCFullYear();
    const numero = Math.floor((jeudi.getTime() - Date.UTC(anneeIso, 0, 1)) / JOUR / 7) + 1;
    return {
      cle: `${anneeIso}-W${String(numero).padStart(2, '0')}`,
      numero,
      debut: lundi.toISOString().slice(0, 10),
    };
  });
}

// Un jour de marge avant le premier lundi : minuit à Paris est la veille en UTC. Les semaines hors
// liste sont écartées à la mise en forme.
function debutDeLaPeriode(semaines) {
  return new Date(Date.parse(`${semaines[0].debut}T00:00:00Z`) - JOUR);
}

// Tickets par semaine ISO (heure de Paris) d'un champ date
function pipelineSemaines(champDate, semaines, filtre) {
  return [
    { $match: { ...filtre, [champDate]: { $gte: debutDeLaPeriode(semaines) } } },
    {
      $group: {
        _id: { $dateToString: { format: '%G-W%V', date: `$${champDate}`, timezone: FUSEAU } },
        nbTickets: { $sum: 1 },
      },
    },
  ];
}

// Créés : par date de création
export function pipelineCrees(semaines, filtreVisibilite = {}) {
  return pipelineSemaines('createdAt', semaines, filtreVisibilite);
}

// Résolus : par date de clôture, tickets TERMINE seulement (un abandon n'est pas une résolution).
// Un ticket rouvert puis refermé compte à sa dernière clôture (dateCloture est remise à null).
export function pipelineResolus(semaines, filtreVisibilite = {}) {
  return pipelineSemaines('dateCloture', semaines, { ...filtreVisibilite, statut: STATUT_TERMINE });
}

// Mise en forme pure (testable sans base) : toutes les valeurs de constantes.js, même à zéro, pour
// que les graphiques gardent les mêmes lignes.
export function mettreEnFormeVolumetrie({
  priorites = [],
  domaines = [],
  services = [],
  nomsServices = new Map(),
  semaines = [],
  crees = [],
  resolus = [],
  charge = [],
  personnes = [],
}) {
  const nombres = (groupes) => new Map(groupes.map((g) => [String(g._id), g.nbTickets]));
  const parPriorite = nombres(priorites);
  const parDomaine = nombres(domaines);
  const parCrees = nombres(crees);
  const parResolus = nombres(resolus);
  const parTechnicien = nombres(charge);

  // Du plus urgent au moins urgent
  const listePriorites = [...PRIORITES].reverse().map((priorite) => ({
    priorite,
    nbTickets: parPriorite.get(priorite) ?? 0,
  }));

  return {
    total: listePriorites.reduce((somme, { nbTickets }) => somme + nbTickets, 0),
    priorites: listePriorites,
    domaines: DOMAINES.map((domaine) => ({ domaine, nbTickets: parDomaine.get(domaine) ?? 0 })),
    services: services.map((groupe) => ({
      id: String(groupe._id),
      nom: nomsServices.get(String(groupe._id)) ?? 'Service inconnu',
      nbTickets: groupe.nbTickets,
    })),
    semaines: semaines.map(({ cle, numero, debut }) => ({
      cle,
      numero,
      debut,
      crees: parCrees.get(cle) ?? 0,
      resolus: parResolus.get(cle) ?? 0,
    })),
    // Du plus chargé au moins chargé, puis par nom. Un technicien introuvable en base garde sa charge
    // sous « Technicien inconnu » (comme « Service inconnu ») : ses tickets ne disparaissent pas.
    charge: [
      ...personnes,
      ...[...parTechnicien.keys()]
        .filter((id) => !personnes.some((personne) => String(personne._id) === id))
        .map((id) => ({ _id: id, prenom: '', nom: 'Technicien inconnu' })),
    ]
      .map((personne) => ({
        id: String(personne._id),
        prenom: personne.prenom,
        nom: personne.nom,
        nbTickets: parTechnicien.get(String(personne._id)) ?? 0,
      }))
      .sort((a, b) => b.nbTickets - a.nbTickets || a.nom.localeCompare(b.nom, 'fr')),
  };
}

// Volumétrie et charge sur les tickets visibles de l'utilisateur. Les noms des services et des
// personnes sont lus ensuite (un seul find chacun) : l'agrégation ne renvoie que des identifiants.
// Personnes de la charge : les gestionnaires actifs, même sans ticket, et toute personne qui porte
// des tickets (un ADMIN peut en avoir pris un).
export async function indicateursVolumetrie(
  utilisateur,
  maintenant = new Date(),
  modeles = { Ticket, Service, User },
) {
  const visibles = filtreTicketsVisibles(utilisateur);
  const semaines = semainesRecentes(maintenant);
  const [priorites, domaines, services, crees, resolus, charge] = await Promise.all([
    modeles.Ticket.aggregate(pipelinePriorites(visibles)),
    modeles.Ticket.aggregate(pipelineDomaines(visibles)),
    modeles.Ticket.aggregate(pipelineServices(visibles)),
    modeles.Ticket.aggregate(pipelineCrees(semaines, visibles)),
    modeles.Ticket.aggregate(pipelineResolus(semaines, visibles)),
    modeles.Ticket.aggregate(pipelineCharge(visibles)),
  ]);

  const [fichesServices, personnes] = await Promise.all([
    modeles.Service.find({ _id: { $in: services.map((groupe) => groupe._id) } })
      .select('nom')
      .lean(),
    modeles.User.find({
      $or: [
        { _id: { $in: charge.map((groupe) => groupe._id) } },
        { role: ROLE_GESTIONNAIRE, actif: true },
      ],
    })
      .select('prenom nom')
      .lean(),
  ]);

  return mettreEnFormeVolumetrie({
    priorites,
    domaines,
    services,
    nomsServices: new Map(fichesServices.map((fiche) => [String(fiche._id), fiche.nom])),
    semaines,
    crees,
    resolus,
    charge,
    personnes,
  });
}

// Requalifications par demandeur (VIGIE-26, cadrage 9.1 et 9.10) : repérer les demandeurs dont la
// priorité est souvent abaissée par le support, signe possible de surdéclaration. Calculé à partir de
// l'historique (VIGIE-9). Décisions du 10/12 :
// - on compte des tickets, pas des requalifications : un ticket requalifié trois fois compte une fois,
//   comme dans le taux de requalification de VIGIE-34, et le taux ne dépasse jamais 100 % ;
// - seules les requalifications à la baisse comptent : une priorité remontée (Moyenne → Haute) veut
//   dire que le demandeur a sous-déclaré, pas qu'il a abusé ;
// - les tickets créés pour un tiers (VIGIE-14) sont exclus : c'est le gestionnaire qui y a saisi
//   l'impact et l'urgence, la requalification ne dit rien du demandeur.

export const NB_DEMANDEURS = 10;

// Rang d'une priorité dans la liste ordonnée BASSE → CRITIQUE (-1 si la valeur est inconnue)
const rangDansHistorique = (valeur) => ({ $indexOfArray: [PRIORITES, valeur] });

// Un seul $group par demandeur : nombre de tickets et nombre de tickets requalifiés à la baisse
// (au moins une entrée « priorite » dont la nouvelle valeur est plus basse que l'ancienne). Seuls les
// demandeurs concernés sont gardés, du plus au moins touché. À égalité, celui qui a le moins de
// tickets passe devant, puis _id pour un ordre stable. Le tri porte sur le nombre et non sur le taux :
// le taux mettrait en tête les tout petits volumes (1 ticket sur 1 = 100 %).
export function pipelineRequalificationsDemandeurs(filtreVisibilite = {}) {
  const requalificationsABaisse = {
    $filter: {
      input: '$historique',
      cond: {
        $and: [
          { $eq: ['$$this.champ', 'priorite'] },
          {
            $lt: [
              rangDansHistorique('$$this.nouvelleValeur'),
              rangDansHistorique('$$this.ancienneValeur'),
            ],
          },
        ],
      },
    },
  };
  return [
    {
      $match: {
        ...filtreVisibilite,
        $expr: { $eq: ['$createur', '$demandeur'] },
      },
    },
    {
      $group: {
        _id: '$demandeur',
        nbTickets: { $sum: 1 },
        nbRequalifies: {
          $sum: { $cond: [{ $gt: [{ $size: requalificationsABaisse }, 0] }, 1, 0] },
        },
      },
    },
    { $match: { nbRequalifies: { $gt: 0 } } },
    { $sort: { nbRequalifies: -1, nbTickets: 1, _id: 1 } },
    { $limit: NB_DEMANDEURS },
  ];
}

// Mise en forme pure : le taux est la part des tickets du demandeur requalifiés à la baisse (≤ 100 %,
// et 0 % possible quand l'arrondi tombe à zéro). Un demandeur introuvable en base (compte supprimé)
// reste listé, sous un nom vide que l'interface remplace.
export function mettreEnFormeRequalifications(groupes = [], personnes = []) {
  const parId = new Map(personnes.map((personne) => [String(personne._id), personne]));
  return groupes.map((groupe) => {
    const personne = parId.get(String(groupe._id));
    return {
      id: String(groupe._id),
      prenom: personne?.prenom ?? '',
      nom: personne?.nom ?? '',
      nbTickets: groupe.nbTickets,
      nbRequalifies: groupe.nbRequalifies,
      taux: pourcentage(groupe.nbRequalifies, groupe.nbTickets),
    };
  });
}

// Les noms sont lus ensuite, en un seul find : l'agrégation ne renvoie que des identifiants
export async function indicateursRequalifications(utilisateur, modeles = { Ticket, User }) {
  const groupes = await modeles.Ticket.aggregate(
    pipelineRequalificationsDemandeurs(filtreTicketsVisibles(utilisateur)),
  );
  const personnes = await modeles.User.find({ _id: { $in: groupes.map((groupe) => groupe._id) } })
    .select('prenom nom')
    .lean();
  return { demandeurs: mettreEnFormeRequalifications(groupes, personnes) };
}
