import mongoose from 'mongoose';
import { config } from '../config/env.js';
import {
  CANAUX,
  DOMAINES,
  IMPACTS,
  PRIORITES,
  RANG_PRIORITE,
  STATUTS,
  URGENCES,
} from '../models/constantes.js';
import { Service, Ticket, User } from '../models/index.js';
import {
  emettre,
  ROOM_PILOTAGE,
  ROOM_SUPPORT,
  roomsConcernes,
  roomTicket,
} from '../socket/index.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';
import { motifRecherche } from '../utils/recherche.js';
import { masquerConcernes, preparerHistorique } from './historiqueService.js';
import { formaterNumero, lireNumero, prochainNumeroTicket } from './numeroService.js';
import { calculerPriorite, verifierRequalification } from './prioriteService.js';
import { deduireDomaine, responsableDuService } from './serviceService.js';
import {
  notifierCreationPourTiers,
  notifierPersonnesEnCopie,
  notifierNouveauTicket,
  notifierRattachement,
  notifierTechnicien,
  prevenirChangementStatut,
} from './notificationService.js';
import { preparerDoublon } from './doublonService.js';
import {
  calculerEcheance,
  echeanceApresAttente,
  minutesOuvreesEntre,
  niveauSla,
} from './slaService.js';
import {
  dateLimiteContestation,
  DELAI_CONTESTATION_JOURS,
  peutContester,
  peutNoter,
  STATUTS_CLOS,
  transitionsDuMenu,
  verifierChangement,
  verifierReouverture,
} from './statutService.js';
import {
  commentairesVisibles,
  filtreTicketsVisibles,
  peutVoirTicket,
} from './visibiliteService.js';
// Position dans la file (VIGIE-41) : même ordre qu'« À traiter », prévenue de chaque changement
import { signalerFileModifiee, TRI_FILE } from './suiviService.js';
// Panne collective (VIGIE-42) : détection relancée à chaque création
import { alerterSiRafale } from './panneService.js';
// Relances (VIGIE-21), importé à part : la ligne du slaService est aussi modifiée par VIGIE-24
import { dateRelance } from './relanceService.js';

// Longueur maximale du titre : celle du compteur du formulaire (docs/ecrans/03-creer-un-ticket.md)
const TITRE_MAX = 120;
// Garde-fou contre un texte démesuré, pas une règle métier : une description reste courte
const REPONSE_MAX = 2000;

// Description guidée (cadrage 9.9) : trois questions, toujours dans le même ordre et avec les mêmes
// intitulés. Tous les tickets ont ainsi une description de même forme (recherche, futur RAG).
export const RUBRIQUES_DESCRIPTION = [
  { champ: 'probleme', intitule: 'Que se passe-t-il ?', obligatoire: true },
  { champ: 'depuis', intitule: 'Depuis quand ?', obligatoire: true },
  { champ: 'messageErreur', intitule: "Quel message d'erreur ?", obligatoire: false },
];

const CHAMPS_CREATION = ['titre', 'description', 'service', 'impact', 'urgence', 'enCopie'];
const COPIES_MAX = 20;
// Le support crée pour un tiers (VIGIE-14) : il choisit en plus le demandeur et le canal d'origine.
// C'est la seule exception à « l'identité vient du jeton » : réservée à ces rôles, et le créateur
// reste toujours lu dans le jeton.
const CHAMPS_CREATION_SUPPORT = CHAMPS_CREATION.filter((champ) => champ !== 'enCopie').concat(
  'demandeur',
  'canal',
);
// APPLICATION est le canal d'un ticket créé par le demandeur lui-même : le support ne le choisit pas
const CANAUX_SUPPORT = CANAUX.filter((canal) => canal !== 'APPLICATION');

// Lecture d'un ticket et liste : uniquement les champs affichés (CONTRIBUTING, Requêtes MongoDB).
// Ni commentaires ni pièces jointes : chaque story les ajoutera avec ses droits. L'historique
// (VIGIE-9) n'est lu que par lireTicket, jamais dans une liste.
const CHAMPS_FICHE =
  'numero titre description service domaine impact urgence prioriteCalculee prioriteFinale statut dateStatut echeanceSla demandeur technicien createdAt updatedAt dateCloture datePriseEnCharge vuParSupportLe resolution nbReouvertures doublonDe derniereRelance canal createur satisfaction jiraIssue';
// Rôles du support : ils font avancer les tickets (une seule équipe, cadrage 3.1)
const ROLES_SUPPORT = ['GESTIONNAIRE', 'ADMIN'];
const CHAMPS_LISTE = 'numero titre service statut prioriteFinale echeanceSla createdAt';
// « Tous les tickets » (fiche 08) : en plus, le domaine, le demandeur, le technicien et la dernière
// mise à jour. Réservés au support et au LECTEUR : un CLIENT qui est suiveur d'un ticket n'a pas à
// voir qui d'autre l'a déclaré ni qui le traite.
const CHAMPS_LISTE_SUPPORT = `${CHAMPS_LISTE} domaine dateStatut updatedAt demandeur technicien`;
// Pagination côté serveur (VIGIE-6) : 10 par page par défaut (fiche 08), 50 au plus
const PAR_PAGE_DEFAUT = 10;
const PAR_PAGE_MAX = 50;
const RECHERCHE_MAX = 100;

function texte(valeur, { libelle, max, obligatoire = true }) {
  if (valeur === undefined || valeur === null || valeur === '') {
    if (obligatoire) {
      throw new ErreurHttp(400, `${libelle} : champ obligatoire`);
    }
    return '';
  }
  if (typeof valeur !== 'string') {
    throw new ErreurHttp(400, `${libelle} : texte attendu`);
  }
  const propre = valeur.trim();
  if (obligatoire && !propre) {
    throw new ErreurHttp(400, `${libelle} : champ obligatoire`);
  }
  if (propre.length > max) {
    throw new ErreurHttp(400, `${libelle} : ${max} caractères au maximum`);
  }
  return propre;
}

// Assemble les trois réponses en un seul texte, avec les intitulés fixes.
// Une rubrique facultative laissée vide est écrite « Non précisé » : la forme reste la même.
export function composerDescription(reponses) {
  if (!reponses || typeof reponses !== 'object' || Array.isArray(reponses)) {
    throw new ErreurHttp(400, 'Description : réponses aux trois questions attendues');
  }
  return RUBRIQUES_DESCRIPTION.map(({ champ, intitule, obligatoire }) => {
    const reponse = texte(reponses[champ], { libelle: intitule, max: REPONSE_MAX, obligatoire });
    return `${intitule}\n${reponse || 'Non précisé'}`;
  }).join('\n\n');
}

// Vérifie le corps de POST /api/tickets. Un champ inconnu est refusé : le demandeur ne choisit
// ni la priorité, ni le délai, ni le statut, ni le demandeur (lu dans le jeton).
export function validerCreation(donnees, role = 'CLIENT') {
  if (!donnees || typeof donnees !== 'object' || Array.isArray(donnees)) {
    throw new ErreurHttp(400, 'Données invalides');
  }
  const pourTiers = ROLES_SUPPORT.includes(role);
  const autorises = pourTiers ? CHAMPS_CREATION_SUPPORT : CHAMPS_CREATION;
  const inconnus = Object.keys(donnees).filter((champ) => !autorises.includes(champ));
  if (inconnus.length) {
    throw new ErreurHttp(400, `Champ non autorisé : ${inconnus.join(', ')}`);
  }
  if (!IMPACTS.includes(donnees.impact)) {
    throw new ErreurHttp(400, 'Impact invalide');
  }
  if (!URGENCES.includes(donnees.urgence)) {
    throw new ErreurHttp(400, 'Urgence invalide');
  }
  if (!mongoose.isObjectIdOrHexString(donnees.service)) {
    throw new ErreurHttp(400, 'Service invalide');
  }
  let enCopie = [];
  if (donnees.enCopie !== undefined) {
    if (
      !Array.isArray(donnees.enCopie) ||
      donnees.enCopie.length > COPIES_MAX ||
      donnees.enCopie.some((id) => !mongoose.isObjectIdOrHexString(id))
    ) {
      throw new ErreurHttp(400, 'Personnes en copie invalides');
    }
    enCopie = [...new Set(donnees.enCopie.map(String))];
    if (enCopie.length !== donnees.enCopie.length) {
      throw new ErreurHttp(400, 'Personne en copie en double');
    }
  }
  const champs = {
    titre: texte(donnees.titre, { libelle: 'Titre', max: TITRE_MAX }),
    description: composerDescription(donnees.description),
    service: donnees.service,
    impact: donnees.impact,
    urgence: donnees.urgence,
    enCopie,
  };
  if (pourTiers) {
    if (!mongoose.isObjectIdOrHexString(donnees.demandeur)) {
      throw new ErreurHttp(400, 'Demandeur invalide');
    }
    if (!CANAUX_SUPPORT.includes(donnees.canal)) {
      throw new ErreurHttp(400, 'Canal d’origine invalide');
    }
    champs.demandeur = donnees.demandeur;
    champs.canal = donnees.canal;
  }
  return champs;
}

// Construit le document du nouveau ticket. Pure (numéro, domaine et date fournis) pour être
// testée sans base de données.
// Motif technique de l'entrée d'historique d'une attribution automatique (décision du 10/12/2026)
export const ATTRIBUTION_AUTOMATIQUE = 'ATTRIBUTION_AUTOMATIQUE';

export function preparerTicket(
  champs,
  utilisateur,
  { numero, domaine, maintenant, responsable = null },
) {
  const priorite = calculerPriorite(champs.impact, champs.urgence);
  // Le demandeur « signale l'incident », même saisi par le support : la frise ne montre pas le
  // créateur à un CLIENT (lireTicket le lui cache)
  const auteur = champs.demandeur ?? utilisateur.id;
  return {
    ...champs,
    numero,
    domaine,
    prioriteCalculee: priorite,
    prioriteFinale: priorite,
    // rangPriorite est recalculé par le schéma à la validation
    statut: 'NOUVEAU',
    dateStatut: maintenant,
    echeanceSla: calculerEcheance(maintenant, priorite),
    // Créé pour un tiers : le tiers est le demandeur (il le voit dans « Mes demandes »), le support
    // reste le créateur. Sinon, le demandeur crée lui-même, par l'application (cadrage 3.1).
    demandeur: champs.demandeur ?? utilisateur.id,
    createur: utilisateur.id,
    canal: champs.canal ?? 'APPLICATION',
    // Technicien responsable du service, attribué automatiquement (décision du 10/12/2026). Le
    // ticket reste NOUVEAU : il est désigné, pas encore pris en charge (jalon et délai inchangés).
    technicien: responsable,
    historique: [
      // Première entrée : la création, base du jalon « Reçu » (cadrage 9.8)
      {
        auteur,
        champ: 'statut',
        ancienneValeur: null,
        nouvelleValeur: 'NOUVEAU',
      },
      // Le motif ATTRIBUTION_AUTOMATIQUE distingue cette attribution d'une attribution par le support
      // (historiqueElements l'affiche « Attribué automatiquement à … », sans auteur)
      ...(responsable
        ? [
            {
              auteur,
              champ: 'technicien',
              ancienneValeur: null,
              nouvelleValeur: responsable,
              motif: ATTRIBUTION_AUTOMATIQUE,
            },
          ]
        : []),
    ],
  };
}

// Délai affiché à l'étape 2 du formulaire, avant la création : même calcul que preparerTicket,
// pour que le client n'ait pas à recopier la matrice ni le calcul en heures ouvrées
export function estimerTicket(impact, urgence, maintenant = new Date()) {
  if (!IMPACTS.includes(impact)) {
    throw new ErreurHttp(400, 'Impact invalide');
  }
  if (!URGENCES.includes(urgence)) {
    throw new ErreurHttp(400, 'Urgence invalide');
  }
  const prioriteCalculee = calculerPriorite(impact, urgence);
  return { prioriteCalculee, echeanceSla: calculerEcheance(maintenant, prioriteCalculee) };
}

// Ajoute la référence affichée (VIG-0042) pour que le client ne recopie pas le format
function avecReference(ticket) {
  return { ...ticket, reference: formaterNumero(ticket.numero) };
}

export async function creerTicket(donnees, utilisateur, piecesJointes = []) {
  // Tout est vérifié avant de prendre un numéro : une requête invalide ne consomme pas de numéro
  const champs = validerCreation(donnees, utilisateur.role);
  if (champs.enCopie.length) {
    const demandeurId = String(champs.demandeur ?? utilisateur.id);
    if (champs.enCopie.includes(demandeurId)) {
      throw new ErreurHttp(400, 'Le demandeur ne peut pas être en copie de son propre ticket');
    }
    const comptes = await User.find({ _id: { $in: champs.enCopie }, role: 'CLIENT', actif: true })
      .select('_id')
      .lean();
    if (comptes.length !== champs.enCopie.length) {
      throw new ErreurHttp(400, 'Personnes en copie invalides ou inactives');
    }
  }
  if (champs.demandeur) {
    // Le demandeur vient du corps de la requête : on vérifie qu'il existe, est actif et déclare des
    // incidents (CLIENT). Le message ne distingue pas ces cas : il n'annonce rien sur les comptes.
    const demandeur = await User.exists({ _id: champs.demandeur, role: 'CLIENT', actif: true });
    if (!demandeur) {
      throw new ErreurHttp(400, 'Demandeur inconnu');
    }
  }
  let domaine;
  try {
    domaine = await deduireDomaine(champs.service);
  } catch (err) {
    // Le service vient du corps de la requête : inconnu, c'est une donnée invalide (400), pas une
    // adresse introuvable (404)
    throw err.status === 404 ? new ErreurHttp(400, 'Service inconnu') : err;
  }
  const responsable = await responsableDuService(champs.service);
  const numero = await prochainNumeroTicket();
  const ticket = await Ticket.create({
    ...preparerTicket(champs, utilisateur, {
      numero,
      domaine,
      maintenant: new Date(),
      responsable,
    }),
    piecesJointes,
  });
  // Le ticket est enregistré : une panne de notification ne doit pas faire échouer la création
  // (le demandeur recevrait une erreur pour un ticket bien créé). On la journalise.
  try {
    await notifierNouveauTicket(ticket._id, utilisateur.id);
  } catch (err) {
    console.error('Notification du nouveau ticket impossible :', err);
  }
  // Le tiers est prévenu qu'un ticket a été ouvert à son nom. Dans son propre try : une panne de la
  // notification du support ne doit pas le priver de la sienne.
  if (champs.demandeur) {
    try {
      await notifierCreationPourTiers(ticket._id, champs.demandeur);
    } catch (err) {
      console.error('Notification du demandeur impossible :', err);
    }
  }
  // VIGIE-28 : les personnes en copie recoivent une notification persistante.
  if (champs.enCopie.length) {
    try {
      await notifierPersonnesEnCopie(ticket._id, champs.enCopie);
    } catch (err) {
      console.error('Notification des personnes en copie impossible :', err);
    }
  }
  // « Mes demandes » du demandeur (VIGIE-18), ouverte dans un autre onglet ou sur un autre appareil
  emettre(roomsConcernes(ticket), 'ticket:cree', { _id: String(ticket._id) });
  // Un ticket de plus dans la file : les tickets moins prioritaires reculent (VIGIE-41)
  await signalerFileModifiee();
  // Rafale de tickets sur ce service : le support est alerté (VIGIE-42). Une panne de la détection
  // ne doit pas faire échouer une création déjà enregistrée.
  try {
    await alerterSiRafale(ticket.service);
  } catch (err) {
    console.error('Détection de panne impossible :', err);
  }
  // Relecture sans jalon : créer un ticket n'est pas l'avoir « vu » (cadrage 9.8), y compris pour
  // un GESTIONNAIRE qui le crée pour un tiers
  return lireTicket(ticket._id, utilisateur, { marquerVu: false });
}

// Rooms prévenues d'une modification : la fiche ouverte, le support, le pilotage, et « Mes
// demandes » du demandeur, des suiveurs et des personnes en copie (VIGIE-18). L'événement ne
// contient que l'identifiant et le statut : chacun recharge par l'API, qui applique ses droits.
export function signalerModification(
  ticket,
  rooms = [roomTicket(ticket._id), ROOM_SUPPORT, ROOM_PILOTAGE, ...roomsConcernes(ticket)],
) {
  emettre(rooms, 'ticket:modifie', { _id: String(ticket._id), statut: ticket.statut });
}

// Jalon « Vu par le support » (cadrage 9.8) : première ouverture par un GESTIONNAIRE (ni LECTEUR
// ni ADMIN). Le filtre vuParSupportLe: null garantit qu'il n'est posé qu'une fois, même à deux.
async function marquerVuParSupport(ticket, utilisateur) {
  if (utilisateur.role !== 'GESTIONNAIRE' || ticket.vuParSupportLe) return;
  const maintenant = new Date();
  const resultat = await Ticket.updateOne(
    { _id: ticket._id, vuParSupportLe: null },
    { $set: { vuParSupportLe: maintenant } },
  );
  if (resultat.modifiedCount) {
    ticket.vuParSupportLe = maintenant;
    // Seul le demandeur est concerné (sa frise avance) : on n'alerte pas tout le support
    signalerModification(ticket, roomTicket(ticket._id));
  }
}

// Un ticket invisible pour cet utilisateur répond comme un ticket inexistant : on ne révèle pas
// quels numéros existent
export async function lireTicket(id, utilisateur, { marquerVu = true } = {}) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const ticket = await Ticket.findById(id)
    // Commentaires (VIGIE-29) et notes internes (VIGIE-47), filtrées juste après selon le rôle
    .select(`${CHAMPS_FICHE} suiveurs enCopie historique commentaires piecesJointes`)
    .populate('service', 'nom')
    // Le rôle s'affiche dans l'en-tête des bulles (« Mamadou Koné · Gestionnaire », VIGIE-52)
    .populate('commentaires.auteur', 'nom prenom role')
    .populate('demandeur', 'nom prenom')
    .populate('createur', 'nom prenom')
    .populate('technicien', 'nom prenom')
    .populate('resolution.auteur', 'nom prenom')
    .populate('historique.auteur', 'nom prenom')
    .lean();
  if (!ticket || !peutVoirTicket(utilisateur, ticket)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  // Notes internes (VIGIE-47) retirées dès la lecture pour un CLIENT, selon le rôle du jeton : toute
  // réponse qui renvoie la fiche (GET, et chaque action qui se termine par lireTicket) en profite
  ticket.commentaires = commentairesVisibles(ticket.commentaires, utilisateur);
  if (marquerVu) await marquerVuParSupport(ticket, utilisateur);

  // Motif du dernier abandon, affiché à la place de la frise (fiche 05)
  if (ticket.statut === 'ABANDONNE') {
    const abandon = ticket.historique.findLast(
      (entree) => entree.champ === 'statut' && entree.nouvelleValeur === 'ABANDONNE',
    );
    ticket.motifAbandon = abandon?.motif ?? null;
  }
  // Doublon (VIGIE-16) : lien vers le ticket principal, et sur le principal la liste des doublons
  // rattachés (fiche 06 : « Doublons · 1 rattaché (INC-1026) »)
  if (ticket.doublonDe) {
    const principal = await Ticket.findById(ticket.doublonDe).select('numero').lean();
    ticket.doublonDe = principal && {
      _id: principal._id,
      reference: formaterNumero(principal.numero),
    };
  }
  if (ROLES_SUPPORT.includes(utilisateur.role)) {
    const doublons = await Ticket.find({ doublonDe: ticket._id })
      .select('numero')
      .sort({ numero: 1 })
      .lean();
    ticket.doublons = doublons.map((doublon) => ({
      _id: doublon._id,
      reference: formaterNumero(doublon.numero),
    }));
  }
  // Statuts du menu « Changer le statut », calculés ici pour ne pas recopier la règle côté client
  if (ROLES_SUPPORT.includes(utilisateur.role)) {
    ticket.transitionsPossibles = transitionsDuMenu(ticket.statut);
  }
  // Contestation (VIGIE-30) : le client ne recalcule pas le délai de 15 jours, on lui dit si le
  // bouton « Contester » est proposé et jusqu'à quand
  if (ticket.statut === 'TERMINE') {
    ticket.contestation = {
      possible: peutContester(ticket, utilisateur),
      jusquau: dateLimiteContestation(ticket.dateCloture),
    };
    // Satisfaction (VIGIE-25) : de même, le serveur dit si les étoiles sont encore proposées
    // (pas encore noté, semaine qui suit la clôture)
    ticket.notationPossible = peutNoter(ticket, utilisateur);
  }

  // Relance (VIGIE-21) : « Sans réponse de votre part, nous vous relancerons le JJ/MM. » La date vient
  // du serveur, qui seul connaît le délai paramétré ; null une fois la relance envoyée.
  if (ticket.statut === 'EN_ATTENTE_DEMANDEUR') {
    ticket.relancePrevueLe = dateRelance(ticket);
  }

  // Historique (VIGIE-9), affiché sur la fiche par ordre chronologique. Tous ceux qui voient le
  // ticket le voient : il ne contient que des changements de statut, d'assignation, de priorité et
  // de domaine (jamais de note interne), et leurs motifs s'adressent aussi au demandeur. Seule
  // exception : un client ne voit pas qui d'autre s'est déclaré concerné (VIGIE-15).
  ticket.historique = masquerConcernes(await preparerHistorique(ticket.historique), utilisateur);

  // Pièces jointes (VIGIE-35) : le nom du fichier sur le disque reste côté serveur ; le client
  // télécharge par l'identifiant de la pièce, après contrôle des droits
  ticket.piecesJointes = (ticket.piecesJointes ?? []).map(
    ({ _id, nomOriginal, typeMime, taille }) => ({
      _id,
      nomOriginal,
      typeMime,
      taille,
    }),
  );

  // Seul leur nombre est renvoyé, pour le champ de réponse du support (« Répondre à Awa Diallo et
  // aux 8 personnes concernées… », VIGIE-52) ; leurs identifiants ne servent qu'au contrôle de
  // visibilité. enCopie non plus n'est pas renvoyé.
  ticket.nbSuiveurs = ticket.suiveurs?.length ?? 0;
  delete ticket.suiveurs;
  delete ticket.enCopie;
  // Canal d'origine et créateur (VIGIE-14) : une information du support. Un CLIENT, y compris celui
  // pour qui le ticket a été créé, ne voit pas qui l'a saisi ni par quel canal.
  if (!ROLES_SUPPORT.includes(utilisateur.role) && utilisateur.role !== 'LECTEUR') {
    delete ticket.canal;
    delete ticket.createur;
    // L'issue Jira (VIGIE-54) est un outil de l'équipe de développement, pas une information du client
    delete ticket.jiraIssue;
  }
  return avecReference(ticket);
}

// Écrit une transition seulement si le ticket est encore dans l'état lu (état attendu dans le
// filtre) : deux gestionnaires qui agissent en même temps ne s'écrasent pas, le second reçoit 409.
async function appliquerTransition(id, filtre, miseAJour) {
  const ticket = await Ticket.findOneAndUpdate({ _id: id, ...filtre }, miseAJour, {
    returnDocument: 'after',
  })
    .select('statut demandeur suiveurs enCopie')
    .lean();
  if (!ticket) {
    const existe = await Ticket.exists({ _id: id });
    throw existe
      ? new ErreurHttp(409, 'Le ticket a été modifié entre-temps : rechargez-le')
      : new ErreurHttp(404, 'Ticket introuvable');
  }
  signalerModification(ticket);
}

function entreeHistorique(utilisateur, champ, ancienneValeur, nouvelleValeur, date, motif) {
  return { auteur: utilisateur.id, champ, ancienneValeur, nouvelleValeur, motif, date };
}

// Écriture d'un changement de statut du menu « Changer le statut ». Pure (ticket lu et date fournis)
// pour être testée sans base de données ; les règles de transition sont dans statutService.
export function preparerChangementStatut(actuel, donnees, utilisateur, maintenant) {
  const vers = donnees?.statut;
  const { motif, resolution } = verifierChangement(actuel.statut, vers, donnees ?? {});

  // Reprise du décompte : l'échéance est repoussée du temps passé en attente (VIGIE-20)
  const reprise = vers === 'EN_COURS' ? echeanceApresAttente(actuel, maintenant) : {};
  const $set = {
    statut: vers,
    dateStatut: maintenant,
    // Remplie à la clôture : le délai de contestation de 15 jours part de cette date
    dateCloture: STATUTS_CLOS.includes(vers) ? maintenant : null,
    // Temps de résolution en minutes ouvrées (Pilotage, VIGIE-24) : TERMINE seulement, un abandon
    // n'est pas une résolution
    minutesResolution:
      vers === 'TERMINE' ? minutesOuvreesEntre(actuel.createdAt, maintenant) : null,
    ...reprise,
  };
  if (resolution) {
    $set.resolution = { ...resolution, auteur: utilisateur.id, date: maintenant };
  }
  return {
    // État attendu. Quand l'échéance est repoussée, elle en fait partie : une requalification faite
    // entre la lecture et l'écriture ne doit pas être écrasée (409, le ticket est à recharger).
    filtre: reprise.echeanceSla
      ? { statut: actuel.statut, echeanceSla: actuel.echeanceSla }
      : { statut: actuel.statut },
    miseAJour: {
      $set,
      $push: {
        historique: entreeHistorique(utilisateur, 'statut', actuel.statut, vers, maintenant, motif),
      },
    },
  };
}

// Menu « Changer le statut » (GESTIONNAIRE, ADMIN) ; les règles sont dans statutService
export async function changerStatut(id, donnees, utilisateur) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const actuel = await Ticket.findById(id)
    .select('statut dateStatut echeanceSla prioriteFinale niveauAlerteSla createdAt')
    .lean();
  if (!actuel) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const { filtre, miseAJour } = preparerChangementStatut(actuel, donnees, utilisateur, new Date());
  await appliquerTransition(id, filtre, miseAJour);
  // Notification et e-mail aux personnes concernées (VIGIE-22)
  await prevenirChangementStatut(id, donnees.statut, utilisateur.id);
  // Un ticket NOUVEAU abandonné quitte la file (VIGIE-41)
  if (actuel.statut === 'NOUVEAU') await signalerFileModifiee();
  return lireTicket(id, utilisateur);
}

// « Prendre en charge » : le gestionnaire connecté devient le technicien et le ticket passe EN_COURS,
// en une seule écriture conditionnelle. Si un collègue l'a pris juste avant, rien n'est écrit : 409.
// VIGIE-8 complétera le message (« Déjà pris par … »), VIGIE-29 l'attribution à un autre technicien.
export async function prendreEnCharge(id, utilisateur) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const maintenant = new Date();
  // createdAt ne change jamais : le lire avant l'écriture conditionnelle ne crée pas de course
  // technicien : celui désigné automatiquement par le service, ou null (décision du 10/12/2026)
  const actuel = await Ticket.findById(id).select('createdAt technicien').lean();
  if (!actuel) throw new ErreurHttp(404, 'Ticket introuvable');
  // Un ticket NOUVEAU désigné à un collègue reste prenable par tout le support (une seule équipe).
  // État attendu : toujours NOUVEAU et même technicien désigné, sinon 409.
  await appliquerTransition(
    id,
    { statut: 'NOUVEAU', technicien: actuel.technicien ?? null },
    {
      $set: {
        statut: 'EN_COURS',
        technicien: utilisateur.id,
        dateStatut: maintenant,
        datePriseEnCharge: maintenant,
        // Délai de prise en charge en minutes ouvrées (Pilotage, VIGIE-24)
        minutesPriseEnCharge: minutesOuvreesEntre(actuel.createdAt, maintenant),
      },
      $push: {
        historique: {
          $each: [
            entreeHistorique(utilisateur, 'statut', 'NOUVEAU', 'EN_COURS', maintenant),
            entreeHistorique(
              utilisateur,
              'technicien',
              actuel.technicien ?? null,
              utilisateur.id,
              maintenant,
            ),
          ],
        },
      },
    },
  );
  // Le ticket passe En cours : notification et e-mail aux personnes concernées (VIGIE-22)
  await prevenirChangementStatut(id, 'EN_COURS', utilisateur.id);
  // Le ticket quitte la file : ceux qui étaient derrière avancent (VIGIE-41)
  await signalerFileModifiee();
  return lireTicket(id, utilisateur);
}

// Tris de la liste (VIGIE-6). Chaque tri finit par le numéro : sans lui, deux tickets de même
// échéance changeraient de page d'une requête à l'autre. La priorité se trie sur rangPriorite, jamais
// sur prioriteFinale (ordre alphabétique). Le statut se trie sur sa valeur : l'ordre alphabétique
// de ABANDONNE, EN_ATTENTE_DEMANDEUR, EN_COURS, NOUVEAU, TERMINE est aussi celui des libellés affichés.
const TRIS = {
  echeance: { champ: 'echeanceSla', ordreDefaut: 'asc' },
  priorite: { champ: 'rangPriorite', ordreDefaut: 'desc' },
  statut: { champ: 'statut', ordreDefaut: 'asc' },
  creation: { champ: 'createdAt', ordreDefaut: 'desc' },
};

// Un paramètre de requête peut arriver en « a,b », en tableau (?a=1&a=2) ou en objet (?a[x]=1) :
// on ne garde que des textes, jamais un objet qui servirait d'opérateur MongoDB ($ne, $gt…).
function listeDeTextes(valeur, nom) {
  if (valeur === undefined || valeur === '') return [];
  const brut = Array.isArray(valeur) ? valeur : [valeur];
  if (brut.some((element) => typeof element !== 'string')) {
    throw new ErreurHttp(400, `${nom} : valeur invalide`);
  }
  return brut.flatMap((element) => element.split(',')).filter(Boolean);
}

// Une ou plusieurs valeurs d'une liste autorisée (« HAUTE,CRITIQUE »)
function valeursAutorisees(valeur, nom, autorisees) {
  const valeurs = listeDeTextes(valeur, nom);
  if (valeurs.some((element) => !autorisees.includes(element))) {
    throw new ErreurHttp(400, `${nom} invalide`);
  }
  return valeurs;
}

function entierPositif(valeur, nom, defaut, max = Infinity) {
  if (valeur === undefined || valeur === '') return defaut;
  const nombre = Number(valeur);
  if (typeof valeur !== 'string' || !Number.isInteger(nombre) || nombre < 1) {
    throw new ErreurHttp(400, `${nom} invalide`);
  }
  return Math.min(nombre, max);
}

// Transforme les paramètres de GET /api/tickets en filtre, tri et pagination MongoDB. Pure : la
// visibilité du rôle est ajoutée par l'appelant, et les services qui correspondent à la recherche
// sont fournis (ils viennent de la base).
export function lireParametresListe(parametres = {}, idsServicesTrouves = []) {
  const statuts = valeursAutorisees(parametres.statut, 'Statut', STATUTS);
  const priorites = valeursAutorisees(parametres.priorite, 'Priorité', PRIORITES);
  const domaines = valeursAutorisees(parametres.domaine, 'Domaine', DOMAINES);
  const techniciens = listeDeTextes(parametres.technicien, 'Technicien');
  const services = listeDeTextes(parametres.service, 'Service');
  if (techniciens.some((id) => !mongoose.isObjectIdOrHexString(id))) {
    throw new ErreurHttp(400, 'Technicien invalide');
  }
  if (services.some((id) => !mongoose.isObjectIdOrHexString(id))) {
    throw new ErreurHttp(400, 'Service invalide');
  }

  const criteres = [];
  if (statuts.length) criteres.push({ statut: { $in: statuts } });
  // Le filtre porte sur prioriteFinale, la priorité affichée (prioriteCalculee n'est qu'une trace)
  if (priorites.length) criteres.push({ prioriteFinale: { $in: priorites } });
  if (domaines.length) criteres.push({ domaine: { $in: domaines } });
  if (techniciens.length) criteres.push({ technicien: { $in: techniciens } });
  if (services.length) criteres.push({ service: { $in: services } });

  // Recherche : un numéro (« VIG-0042 », « vig42 », « 42 ») ou un morceau du titre ou du nom du service
  const q = typeof parametres.q === 'string' ? parametres.q.trim() : '';
  if (parametres.q !== undefined && typeof parametres.q !== 'string') {
    throw new ErreurHttp(400, 'Recherche invalide');
  }
  if (q.length > RECHERCHE_MAX) {
    throw new ErreurHttp(400, `Recherche : ${RECHERCHE_MAX} caractères au maximum`);
  }
  if (q) {
    const numero = lireNumero(q);
    const motif = motifRecherche(q);
    const alternatives = [{ titre: motif }, { service: { $in: idsServicesTrouves } }];
    if (numero !== null) alternatives.push({ numero });
    criteres.push({ $or: alternatives });
  }

  const tri = parametres.tri ?? 'creation';
  if (!Object.hasOwn(TRIS, tri)) {
    throw new ErreurHttp(400, 'Tri invalide');
  }
  const ordre = parametres.ordre ?? TRIS[tri].ordreDefaut;
  if (!['asc', 'desc'].includes(ordre)) {
    throw new ErreurHttp(400, 'Ordre invalide');
  }
  const sens = ordre === 'asc' ? 1 : -1;
  // Départage de la priorité par l'échéance, comme la file « À traiter » (cadrage 9.8)
  const departage = tri === 'priorite' ? { echeanceSla: 1 } : {};
  // Échéance : les tickets clos gardent leur dernière échéance et celle d'un ticket en attente du
  // demandeur est suspendue ; les trier avec les autres mêlerait des dates sans objet aux retards.
  // D'abord les tickets en cours de délai, puis ceux en attente, puis les clos, quel que soit le sens.
  const groupe = tri === 'echeance' ? { etapeEcheance: 1 } : {};

  return {
    criteres,
    tri: { ...groupe, [TRIS[tri].champ]: sens, ...departage, numero: sens },
    page: entierPositif(parametres.page, 'Page', 1),
    parPage: entierPositif(parametres.parPage, 'Taille de page', PAR_PAGE_DEFAUT, PAR_PAGE_MAX),
  };
}

// Filtre de la liste : la visibilité du rôle et les critères demandés doivent tous être respectés.
// $and et non une fusion d'objets : la visibilité d'un CLIENT est un $or, la recherche en est un autre,
// et le second écraserait le premier.
export function filtreListe(utilisateur, criteres) {
  return { $and: [filtreTicketsVisibles(utilisateur), ...criteres] };
}

// Groupe du tri par échéance (voir lireParametresListe) : 0 en cours de délai, 1 en attente du
// demandeur, 2 clos. Calculé par MongoDB au moment du tri : rien à tenir à jour dans le ticket.
const ETAPE_ECHEANCE = {
  $switch: {
    branches: [
      { case: { $in: ['$statut', ['TERMINE', 'ABANDONNE']] }, then: 2 },
      { case: { $eq: ['$statut', 'EN_ATTENTE_DEMANDEUR'] }, then: 1 },
    ],
    default: 0,
  },
};

// Une page triée par échéance : find() ne sait pas trier sur une valeur calculée, d'où l'agrégation.
// Contrairement à find(), aggregate() ne convertit pas les identifiants texte en ObjectId : cast()
// applique d'abord le schéma au filtre.
async function pageParEcheance(filtre, tri, champs, saut, limite) {
  const projection = Object.fromEntries(champs.split(' ').map((champ) => [champ, 1]));
  return Ticket.aggregate([
    { $match: Ticket.find(filtre).cast() },
    { $addFields: { etapeEcheance: ETAPE_ECHEANCE } },
    { $sort: tri },
    { $skip: saut },
    { $limit: limite },
    { $project: projection },
  ]);
}

// Tickets visibles, paginés (VIGIE-6) : « Mes demandes » pour un CLIENT, « Tous les tickets » pour le
// support. La visibilité du rôle s'applique toujours, quels que soient les filtres demandés.
export async function listerTickets(utilisateur, parametres = {}, maintenant = new Date()) {
  // Les services dont le nom correspond à la recherche : le ticket ne porte que l'identifiant du service
  const q = typeof parametres.q === 'string' ? parametres.q.trim() : '';
  let idsServices = [];
  if (q && q.length <= RECHERCHE_MAX) {
    const motif = motifRecherche(q);
    idsServices = await Service.find({ nom: motif }).distinct('_id');
  }
  const { criteres, tri, page, parPage } = lireParametresListe(parametres, idsServices);
  const filtre = filtreListe(utilisateur, criteres);

  const estClient = utilisateur.role === 'CLIENT';
  const champs = estClient ? CHAMPS_LISTE : CHAMPS_LISTE_SUPPORT;
  const saut = (page - 1) * parPage;
  const personnes = estClient
    ? []
    : [
        { path: 'demandeur', select: 'nom prenom' },
        { path: 'technicien', select: 'nom prenom' },
      ];
  const lireTickets = async () => {
    if (tri.etapeEcheance) {
      const lignes = await pageParEcheance(filtre, tri, champs, saut, parPage);
      return Ticket.populate(lignes, [{ path: 'service', select: 'nom' }, ...personnes]);
    }
    return Ticket.find(filtre)
      .select(champs)
      .populate([{ path: 'service', select: 'nom' }, ...personnes])
      .sort(tri)
      .skip(saut)
      .limit(parPage)
      .lean();
  };
  const [tickets, total] = await Promise.all([lireTickets(), Ticket.countDocuments(filtre)]);
  return {
    // Niveau SLA calculé ici pour ne pas recopier la règle côté client (comme « À traiter »)
    tickets: tickets.map((ticket) =>
      estClient
        ? avecReference(ticket)
        : { ...avecReference(ticket), sla: niveauSla(ticket, maintenant) },
    ),
    // Pour afficher « reste 1 j » : longueur d'une journée ouvrée, en minutes
    minutesParJour: config.sla.fin - config.sla.debut,
    total,
    page,
    parPage,
    totalPages: Math.max(1, Math.ceil(total / parPage)),
  };
}

// « À traiter » (VIGIE-31, fiche 07) : ce que le technicien doit traiter maintenant.
// Chaque section s'appuie sur un index du schéma (cadrage 9.10) ; 50 lignes au plus par section,
// les compteurs portent sur tous les tickets.
// createdAt : l'étiquette « Panne probable » ne marque que les tickets de la rafale (VIGIE-42)
const CHAMPS_FILE =
  'numero titre service domaine statut prioriteFinale echeanceSla dateStatut demandeur suiveurs createdAt';
const FILE_MAX = 50;

// Une ligne de tableau : champs affichés, niveau SLA et nombre de personnes concernées
// (le demandeur et les suiveurs ; les identifiants des suiveurs ne sont pas renvoyés)
function ligneDeFile(ticket, maintenant) {
  const { suiveurs = [], ...ligne } = ticket;
  return {
    ...avecReference(ligne),
    concernes: 1 + suiveurs.length,
    sla: niveauSla(ticket, maintenant),
  };
}

function chercherFile(filtre, tri) {
  return Ticket.find(filtre)
    .select(CHAMPS_FILE)
    .populate('service', 'nom')
    .populate('demandeur', 'nom prenom')
    .sort(tri)
    .limit(FILE_MAX)
    .lean();
}

export async function maFile(utilisateur, maintenant = new Date()) {
  const [aPrendre, enCours, enAttente, totalAPrendre, totalEnAttente] = await Promise.all([
    // Une seule équipe support : tous les nouveaux tickets, sans filtre par domaine (cadrage 3.1).
    // Même ordre que la position dans la file (cadrage 9.8, VIGIE-41) : priorité, échéance, puis
    // ancienneté à échéance égale. TRI_FILE est partagé pour que les deux ne divergent jamais.
    chercherFile({ statut: 'NOUVEAU' }, TRI_FILE),
    chercherFile(
      { technicien: utilisateur.id, statut: 'EN_COURS' },
      { echeanceSla: 1, rangPriorite: -1 },
    ),
    // Tous les tickets en attente du demandeur, de l'attente la plus ancienne à la plus récente
    // (décision du 20/11 : vue d'équipe, quel que soit le technicien)
    chercherFile({ statut: 'EN_ATTENTE_DEMANDEUR' }, { dateStatut: 1 }),
    Ticket.countDocuments({ statut: 'NOUVEAU' }),
    Ticket.countDocuments({ statut: 'EN_ATTENTE_DEMANDEUR' }),
  ]);

  const lignes = (tickets) => tickets.map((ticket) => ligneDeFile(ticket, maintenant));
  const sections = {
    aPrendre: lignes(aPrendre),
    enCours: lignes(enCours),
    enAttente: lignes(enAttente),
  };
  // « Alertes SLA » : tickets à prendre ou en cours chez moi, en retard ou proches de l'échéance
  const surveilles = [...sections.aPrendre, ...sections.enCours];
  const compter = (niveau) => surveilles.filter((ligne) => ligne.sla?.niveau === niveau).length;

  return {
    ...sections,
    compteurs: {
      aPrendre: totalAPrendre,
      aPrendreCritiques: sections.aPrendre.filter((l) => l.prioriteFinale === 'CRITIQUE').length,
      enCours: sections.enCours.length,
      enRetard: compter('EN_RETARD'),
      echeanceProche: compter('ECHEANCE_PROCHE'),
      enAttente: totalEnAttente,
      // Attente la plus ancienne (en minutes), pour « le plus ancien : depuis 4 j »
      attenteLaPlusAncienne: sections.enAttente[0]?.sla?.minutes ?? null,
    },
    // Pour afficher « reste 1 j » : longueur d'une journée ouvrée, en minutes
    minutesParJour: config.sla.fin - config.sla.debut,
  };
}

// Correction du domaine par le support (critère repris de VIGIE-4) : par exemple un ticket
// « Autre / je ne sais pas », arrivé en A_QUALIFIER, une fois qualifié. Tracée dans l'historique.
export async function corrigerDomaine(id, domaine, utilisateur) {
  if (!DOMAINES.includes(domaine)) {
    throw new ErreurHttp(400, 'Domaine technique invalide');
  }
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const ticket = await Ticket.findById(id);
  if (!ticket) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  if (ticket.domaine === domaine) {
    throw new ErreurHttp(400, 'Le ticket a déjà ce domaine');
  }

  ticket.historique.push({
    auteur: utilisateur.id,
    champ: 'domaine',
    ancienneValeur: ticket.domaine,
    nouvelleValeur: domaine,
  });
  ticket.domaine = domaine;
  try {
    // optimisticConcurrency : refuse l'écriture si le ticket a changé depuis sa lecture
    await ticket.save();
  } catch (err) {
    if (err instanceof mongoose.Error.VersionError) {
      throw new ErreurHttp(409, 'Le ticket a été modifié entre-temps : rechargez-le');
    }
    throw err;
  }
  // « Par domaine » du Pilotage (VIGIE-33) et les listes du support se mettent à jour en direct
  signalerModification(ticket);
  return lireTicket(ticket._id, utilisateur);
}

// Requalification de la priorité (VIGIE-5) : construit l'écriture à faire. Pure (ticket lu et date
// fournis) pour être testée sans base de données.
// - prioriteCalculee ne change pas : elle garde la trace de ce qu'avait déduit la matrice ;
// - rangPriorite est écrit avec prioriteFinale : findOneAndUpdate ne passe pas par le schéma ;
// - l'échéance repart de la requalification, avec le délai complet de la nouvelle priorité
//   (décision du 20/11/2026, cadrage 9.2) ; l'alerte SLA déjà envoyée ne vaut plus pour elle.
export function preparerRequalification(actuel, donnees, utilisateur, maintenant) {
  if (STATUTS_CLOS.includes(actuel.statut)) {
    throw new ErreurHttp(409, 'Ticket clos : la priorité ne peut plus être requalifiée');
  }
  const { priorite, motif } = verifierRequalification(actuel.prioriteFinale, donnees);
  // En attente du demandeur, le nouveau délai complet part de l'entrée en attente (dateStatut), pas de
  // maintenant : la reprise (echeanceApresAttente) ajoute ensuite toute l'attente, et le ticket garde
  // le délai complet de sa nouvelle priorité. dateStatut ne bouge pas : il sert aussi à « Suspendu
  // depuis… » et à l'ordre de l'onglet « En attente » d'« À traiter ».
  const enAttente = actuel.statut === 'EN_ATTENTE_DEMANDEUR' && actuel.dateStatut;
  return {
    // État attendu : si un collègue a requalifié ou clos le ticket entre-temps, rien n'est écrit (409).
    // En attente, on attend aussi la même entrée en attente : une reprise entre-temps changerait la base.
    filtre: {
      prioriteFinale: actuel.prioriteFinale,
      statut: { $nin: STATUTS_CLOS },
      ...(enAttente && { dateStatut: actuel.dateStatut }),
    },
    miseAJour: {
      $set: {
        prioriteFinale: priorite,
        rangPriorite: RANG_PRIORITE[priorite],
        echeanceSla: calculerEcheance(enAttente ? actuel.dateStatut : maintenant, priorite),
        niveauAlerteSla: 'AUCUNE',
      },
      $push: {
        historique: entreeHistorique(
          utilisateur,
          'priorite',
          actuel.prioriteFinale,
          priorite,
          maintenant,
          motif,
        ),
      },
    },
  };
}

// « Requalifier la priorité » (GESTIONNAIRE, ADMIN) : le client ne peut jamais la modifier
export async function requalifierPriorite(id, donnees, utilisateur) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const actuel = await Ticket.findById(id).select('statut prioriteFinale dateStatut').lean();
  if (!actuel) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const { filtre, miseAJour } = preparerRequalification(actuel, donnees, utilisateur, new Date());
  await appliquerTransition(id, filtre, miseAJour);
  // Un ticket NOUVEAU requalifié change de place dans la file (VIGIE-41)
  if (actuel.statut === 'NOUVEAU') await signalerFileModifiee();
  return lireTicket(id, utilisateur);
}

// Réouverture d'un ticket terminé (VIGIE-30, cadrage 3.1) : contestation par le demandeur dans les
// 15 jours, ou réouverture par le support à tout moment. Construit l'écriture à faire ; pure (ticket
// lu et date fournis) pour être testée sans base de données.
// - le ticket repasse EN_COURS chez le même technicien (technicien et datePriseEnCharge inchangés) ;
// - dateCloture revient à null : le délai de 15 jours repartira de la prochaine clôture (cadrage 9.11) ;
// - l'échéance repart de la réouverture, avec le délai complet de la priorité, comme pour une
//   requalification (cadrage 9.2) ; l'alerte SLA déjà envoyée ne vaut plus ;
// - la résolution reste enregistrée (elle n'est affichée qu'à un ticket terminé) : la clôture
//   suivante la redemande et la remplace (cadrage 9.9) ;
// - la note de satisfaction est effacée (VIGIE-25) ;
// - le motif de la contestation est aussi ajouté aux échanges (parcours 3 : « Votre motif a été
//   ajouté aux échanges »), pour que le technicien le lise avec la conversation.
export function preparerReouverture(actuel, donnees, utilisateur, maintenant) {
  const motif = verifierReouverture(actuel, donnees, utilisateur, maintenant);
  const contestation = utilisateur.role === 'CLIENT';
  const $push = {
    historique: entreeHistorique(utilisateur, 'statut', 'TERMINE', 'EN_COURS', maintenant, motif),
  };
  if (contestation) {
    $push.commentaires = { auteur: utilisateur.id, texte: motif, date: maintenant };
  }
  return {
    contestation,
    // État attendu : si le ticket a déjà été rouvert (et peut-être reclos) entre-temps, rien n'est
    // écrit (409) ; une double soumission ne compte pas deux réouvertures
    filtre: { statut: 'TERMINE', dateCloture: actuel.dateCloture },
    miseAJour: {
      $set: {
        statut: 'EN_COURS',
        dateStatut: maintenant,
        dateCloture: null,
        // Le ticket n'est plus résolu : sa durée sera recalculée à la prochaine clôture
        minutesResolution: null,
        echeanceSla: calculerEcheance(maintenant, actuel.prioriteFinale),
        niveauAlerteSla: 'AUCUNE',
      },
      // La note de satisfaction jugeait une résolution qui n'a pas tenu : elle est effacée, et le
      // demandeur pourra noter de nouveau après la prochaine clôture (VIGIE-25, décision du 09/12)
      $unset: { satisfaction: 1, dateSatisfaction: 1 },
      $inc: { nbReouvertures: 1 },
      $push,
    },
  };
}

// « Contester » (demandeur) ou « Rouvrir le ticket » (support). Le technicien est prévenu, sauf
// s'il rouvre lui-même son ticket.
export async function rouvrirTicket(id, donnees, utilisateur) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const actuel = await Ticket.findById(id)
    .select('statut demandeur suiveurs enCopie technicien prioriteFinale dateCloture')
    .lean();
  // Un ticket invisible répond comme un ticket inexistant
  if (!actuel || !peutVoirTicket(utilisateur, actuel)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const { contestation, filtre, miseAJour } = preparerReouverture(
    actuel,
    donnees,
    utilisateur,
    new Date(),
  );
  await appliquerTransition(id, filtre, miseAJour);
  // Retour En cours : notification et e-mail aux personnes concernées, sauf l'auteur (le demandeur
  // qui conteste). Le technicien a sa propre notification ci-dessous : il n'en reçoit pas deux.
  await prevenirChangementStatut(id, 'EN_COURS', utilisateur.id, {
    exclus: actuel.technicien ? [actuel.technicien] : [],
  });
  if (actuel.technicien && String(actuel.technicien) !== String(utilisateur.id)) {
    await notifierTechnicien(
      id,
      actuel.technicien,
      contestation ? 'TICKET_CONTESTE' : 'CHANGEMENT_STATUT',
    );
  }
  return lireTicket(id, utilisateur);
}

// « Mes demandes » (VIGIE-18, fiche 02) : l'accueil du CLIENT. Trois cartes de synthèse (ce qui est
// en cours, ce qui attend sa réponse, ce qu'il peut encore contester), ses tickets récents et ceux
// qu'il suit. Mis à jour en direct : chaque modification est émise dans sa room user:<id>.
const STATUTS_EN_COURS = ['NOUVEAU', 'EN_COURS'];
const CHAMPS_DEMANDE =
  'numero titre service statut dateStatut echeanceSla dateCloture datePriseEnCharge demandeur technicien suiveurs updatedAt';
const DEMANDES_MAX = 50;
// Titres cités dans le détail d'une carte : la ligne est tronquée au-delà
const TITRES_MAX = 3;

// Une ligne de liste. Les identifiants des suiveurs ne sont jamais renvoyés à un client : seulement
// leur nombre, avec le demandeur (« 9 personnes concernées »).
export function ligneDemande(ticket, utilisateur, maintenant = new Date()) {
  const { suiveurs = [], numero, ...ligne } = ticket;
  const resultat = {
    ...ligne,
    reference: formaterNumero(numero),
    concernes: 1 + suiveurs.length,
  };
  if (ticket.statut === 'TERMINE') {
    resultat.contestation = {
      possible: peutContester(ticket, utilisateur, maintenant),
      jusquau: dateLimiteContestation(ticket.dateCloture),
    };
  }
  return resultat;
}

// Cartes de synthèse, calculées sur les tickets dont l'utilisateur est le demandeur. Pure.
// - « En cours » : NOUVEAU et EN_COURS, du point de vue du demandeur le support s'en occupe ;
// - « Attendent ma réponse » : EN_ATTENTE_DEMANDEUR, avec l'attente la plus ancienne ;
// - « Terminés à confirmer » : TERMINE encore contestables, avec la limite la plus proche.
// Phrase d'accueil : le ticket pris en charge le plus récemment (fiche 02).
export function syntheseDemandes(lignes) {
  const carte = (tickets) => ({
    nombre: tickets.length,
    titres: tickets.slice(0, TITRES_MAX).map((ticket) => ticket.titre),
  });
  const plusAncienne = (dates) =>
    dates.length ? new Date(Math.min(...dates.map((date) => new Date(date)))) : null;

  const enCours = lignes.filter((ligne) => STATUTS_EN_COURS.includes(ligne.statut));
  const enAttente = lignes.filter((ligne) => ligne.statut === 'EN_ATTENTE_DEMANDEUR');
  const aConfirmer = lignes.filter((ligne) => ligne.contestation?.possible);
  const priseEnCharge = enCours
    .filter((ligne) => ligne.statut === 'EN_COURS' && ligne.technicien && ligne.datePriseEnCharge)
    .sort((a, b) => new Date(b.datePriseEnCharge) - new Date(a.datePriseEnCharge))[0];

  return {
    enCours: carte(enCours),
    enAttente: { ...carte(enAttente), depuis: plusAncienne(enAttente.map((l) => l.dateStatut)) },
    aConfirmer: {
      ...carte(aConfirmer),
      jusquau: plusAncienne(aConfirmer.map((l) => l.contestation.jusquau)),
    },
    priseEnCharge: priseEnCharge
      ? {
          service: priseEnCharge.service?.nom ?? null,
          technicien: priseEnCharge.technicien,
          depuis: priseEnCharge.datePriseEnCharge,
        }
      : null,
  };
}

function chercherDemandes(filtre, limite) {
  const requete = Ticket.find(filtre)
    .select(CHAMPS_DEMANDE)
    .populate('service', 'nom')
    .populate('demandeur', 'nom prenom')
    .populate('technicien', 'nom prenom')
    .sort({ updatedAt: -1 });
  return (limite ? requete.limit(limite) : requete).lean();
}

export async function mesDemandes(utilisateur, maintenant = new Date()) {
  if (utilisateur.role !== 'CLIENT') {
    throw new ErreurHttp(403, 'Réservé aux demandeurs');
  }
  const moi = utilisateur.id;
  // Début de la fenêtre de contestation : un ticket clos avant ne compte plus dans les cartes
  const debutContestation = new Date(
    maintenant.getTime() - DELAI_CONTESTATION_JOURS * 24 * 60 * 60 * 1000,
  );
  const [actifs, recents, suivis] = await Promise.all([
    // Cartes : tous les tickets qui demandent une action ou une attention, sans limite (peu nombreux)
    chercherDemandes({
      demandeur: moi,
      $or: [
        { statut: { $in: [...STATUTS_EN_COURS, 'EN_ATTENTE_DEMANDEUR'] } },
        { statut: 'TERMINE', dateCloture: { $gte: debutContestation } },
      ],
    }),
    // Listes : les plus récemment modifiés d'abord (un nouveau commentaire fait remonter le ticket)
    chercherDemandes({ demandeur: moi }, DEMANDES_MAX),
    // Signalés par d'autres, que je suis ou dont je suis en copie
    chercherDemandes(
      { demandeur: { $ne: moi }, $or: [{ suiveurs: moi }, { enCopie: moi }] },
      DEMANDES_MAX,
    ),
  ]);
  const lignes = (tickets) =>
    tickets.map((ticket) => ligneDemande(ticket, utilisateur, maintenant));
  return {
    synthese: syntheseDemandes(lignes(actifs)),
    recents: lignes(recents),
    suivis: lignes(suivis),
  };
}

// « Marquer comme doublon » (VIGIE-16, GESTIONNAIRE et ADMIN) : le ticket est abandonné et rattaché
// au ticket principal, que son demandeur et ses suiveurs suivent désormais. Les règles et les
// écritures sont dans doublonService (preparerDoublon).
// Deux écritures, sans transaction (MongoDB local sans replica set) : le doublon d'abord, avec
// l'état attendu dans le filtre, car c'est lui qui protège d'un double rattachement ; le
// principal ensuite, qui ne fait qu'ajouter des suiveurs et une ligne d'historique.
export async function marquerDoublon(id, donnees, utilisateur) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const principalId = donnees?.principalId;
  if (!mongoose.isObjectIdOrHexString(principalId)) {
    throw new ErreurHttp(400, 'Ticket principal invalide');
  }
  const champs = 'numero statut demandeur suiveurs enCopie doublonDe';
  const [doublon, principal] = await Promise.all([
    Ticket.findById(id).select(champs).lean(),
    Ticket.findById(principalId).select(champs).lean(),
  ]);
  if (!doublon) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  if (!principal) {
    throw new ErreurHttp(400, 'Ticket principal introuvable');
  }
  const ecritures = preparerDoublon(doublon, principal, utilisateur, new Date());
  // appliquerTransition ajoute lui-même l'_id au filtre
  const { statut, doublonDe } = ecritures.doublon.filtre;
  await appliquerTransition(id, { statut, doublonDe }, ecritures.doublon.miseAJour);
  // Un ticket NOUVEAU rattaché est abandonné : il quitte la file (VIGIE-41)
  if (doublon.statut === 'NOUVEAU') await signalerFileModifiee();

  const principalModifie = await Ticket.findOneAndUpdate(
    ecritures.principal.filtre,
    ecritures.principal.miseAJour,
    { returnDocument: 'after' },
  )
    .select('statut demandeur suiveurs enCopie')
    .lean();
  if (principalModifie) signalerModification(principalModifie);

  // Le demandeur et les suiveurs du doublon sont prévenus, sauf l'auteur du rattachement
  const prevenus = [doublon.demandeur, ...(doublon.suiveurs ?? [])]
    .map(String)
    .filter(
      (personne, index, liste) =>
        personne !== String(utilisateur.id) && liste.indexOf(personne) === index,
    );
  await notifierRattachement(principal._id, prevenus);
  // Le doublon passe Abandonné (VIGIE-22). Dans la cloche, ceux qui viennent de recevoir « Ticket
  // rattaché » n'ont pas de seconde notification : seules les personnes en copie en reçoivent une.
  // L'e-mail part à tous, et précise le ticket principal qu'ils suivent désormais.
  await prevenirChangementStatut(id, 'ABANDONNE', utilisateur.id, { exclus: prevenus });
  return lireTicket(id, utilisateur);
}

// Fenêtre « Marquer comme doublon » : tickets ouverts proposés comme principal (doublonService)
export { chercherPrincipaux } from './doublonService.js';
