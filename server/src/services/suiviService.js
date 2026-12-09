import mongoose from 'mongoose';
import { config } from '../config/env.js';
import { Ticket } from '../models/index.js';
import { emettre, roomsConcernes } from '../socket/index.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';
import { peutVoirTicket } from './visibiliteService.js';

// Suivi de la prise en charge (VIGIE-41, cadrage 9.8) : sur un ticket NOUVEAU, le demandeur voit sa
// position dans la file et une estimation du délai de prise en charge. La frise des 4 jalons et
// « Vu par le support » sont faits ailleurs (VIGIE-7, VIGIE-45).

// Seuils confirmés en équipe le 19/11 (cadrage 9.10) : en dessous de 10 tickets comparables, une
// fourchette ne voudrait rien dire ; au-delà de 90 jours, elle ne reflète plus l'équipe actuelle.
export const FENETRE_ESTIMATION_JOURS = 90;
export const TICKETS_MIN_ESTIMATION = 10;

// La file : les tickets NOUVEAU, dans l'ordre de « À traiter » (VIGIE-31) : priorité décroissante
// (rangPriorite, numérique), puis échéance la plus proche. À échéance égale (tickets créés la nuit :
// le SLA part tous de l'ouverture du lendemain), le plus ancien d'abord, par son _id qui croît avec
// la date de création. « À traiter » trie de la même façon (ticketService, maFile).
export const TRI_FILE = { rangPriorite: -1, echeanceSla: 1, _id: 1 };

// Tickets placés devant `ticket` dans la file. On les compte (countDocuments) sans jamais les lire :
// la position est un simple nombre, rien ne sort sur les autres tickets (cadrage 9.8).
export function filtreTicketsDevant(ticket) {
  const { _id, rangPriorite, echeanceSla } = ticket;
  return {
    statut: 'NOUVEAU',
    $or: [
      { rangPriorite: { $gt: rangPriorite } },
      { rangPriorite, echeanceSla: { $lt: echeanceSla } },
      { rangPriorite, echeanceSla, _id: { $lt: _id } },
    ],
  };
}

// « Vous êtes 4e » : 3 tickets devant, donc 4e
export async function calculerPositionFile(ticket, modele = Ticket) {
  return (await modele.countDocuments(filtreTicketsDevant(ticket))) + 1;
}

// Délai de prise en charge des tickets de même priorité, pris en charge ces 90 derniers jours.
// Le délai est celui enregistré à la prise en charge (minutesPriseEnCharge, en minutes ouvrées comme
// le SLA, VIGIE-24) : MongoDB ne sait pas compter les heures ouvrées, il n'a plus qu'à trier.
// $percentile (MongoDB 7 et plus) donne les 25e et 75e percentiles : la moitié des tickets a été
// prise en charge dans cette fourchette, sans qu'un ticket exceptionnel ne la déforme.
export function pipelineEstimation(priorite, maintenant = new Date()) {
  const debut = new Date(maintenant.getTime() - FENETRE_ESTIMATION_JOURS * 24 * 60 * 60 * 1000);
  return [
    {
      $match: {
        prioriteFinale: priorite,
        datePriseEnCharge: { $gte: debut },
        minutesPriseEnCharge: { $ne: null },
      },
    },
    {
      $group: {
        _id: null,
        nbTickets: { $sum: 1 },
        // « approximate » est la seule méthode acceptée par MongoDB dans un $group
        quartiles: {
          $percentile: { input: '$minutesPriseEnCharge', p: [0.25, 0.75], method: 'approximate' },
        },
      },
    },
  ];
}

// Résultat de l'agrégation → fourchette en minutes ouvrées arrondies, ou null sous le seuil.
// Pure, pour être testée sans base.
export function mettreEnFormeEstimation(groupes) {
  const groupe = groupes[0];
  if (!groupe || groupe.nbTickets < TICKETS_MIN_ESTIMATION) return null;
  const [bas, haut] = groupe.quartiles;
  return { minMinutes: Math.round(bas), maxMinutes: Math.round(haut) };
}

export async function estimerPriseEnCharge(priorite, maintenant = new Date(), modele = Ticket) {
  return mettreEnFormeEstimation(await modele.aggregate(pipelineEstimation(priorite, maintenant)));
}

// GET /api/tickets/:id/suivi. Après la prise en charge (ou tout autre statut que NOUVEAU), position
// et estimation valent null : le client ne les affiche plus et la frise a avancé.
export async function suiviTicket(id, utilisateur, maintenant = new Date(), modele = Ticket) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const ticket = await modele
    .findById(id)
    .select('statut prioriteFinale rangPriorite echeanceSla demandeur suiveurs enCopie')
    .lean();
  // Un ticket invisible pour cet utilisateur répond comme un ticket inexistant, comme la fiche
  // (décision du 09/12) : on ne révèle pas quels tickets existent
  if (!ticket || !peutVoirTicket(utilisateur, ticket)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  // Pour écrire « 1 j 3 h » : longueur d'une journée ouvrée, en minutes (comme le Pilotage)
  const minutesParJour = config.sla.fin - config.sla.debut;
  if (ticket.statut !== 'NOUVEAU') {
    return { position: null, estimation: null, minutesParJour };
  }
  const [position, estimation] = await Promise.all([
    calculerPositionFile(ticket, modele),
    estimerPriseEnCharge(ticket.prioriteFinale, maintenant, modele),
  ]);
  return { position, estimation, minutesParJour };
}

// Rooms user:<id> des personnes qui voient un ticket NOUVEAU : demandeur, suiveurs et personnes en
// copie (roomsConcernes, comme « Mes demandes »), sans doublon.
export async function roomsDeLaFile(modele = Ticket) {
  const tickets = await modele
    .find({ statut: 'NOUVEAU' })
    .select('demandeur suiveurs enCopie')
    .lean();
  return [...new Set(tickets.flatMap(roomsConcernes))];
}

// À appeler quand la file change (ticket créé, pris en charge, attribué, abandonné ou requalifié
// alors qu'il était NOUVEAU). L'événement ne contient rien : chacun rappelle GET /suivi, qui applique
// ses droits (l'API reste la source de vérité, cadrage §5). Ne lève jamais d'erreur : la
// modification est déjà enregistrée, une panne du temps réel ne doit pas la faire échouer.
export async function signalerFileModifiee(modele = Ticket, envoyer = emettre) {
  try {
    const rooms = await roomsDeLaFile(modele);
    if (rooms.length) envoyer(rooms, 'file:modifiee');
  } catch (err) {
    console.error('Signalement de la file impossible :', err);
  }
}
