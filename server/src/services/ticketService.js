
import mongoose from 'mongoose';
import { config } from '../config/env.js';
import { DOMAINES, IMPACTS, RANG_PRIORITE, URGENCES } from '../models/constantes.js';
import { Ticket } from '../models/index.js';
import { emettre, ROOM_PILOTAGE, ROOM_SUPPORT, roomTicket } from '../socket/index.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';
import { masquerConcernes, preparerHistorique } from './historiqueService.js';
import { formaterNumero, prochainNumeroTicket } from './numeroService.js';
import { calculerPriorite, verifierRequalification } from './prioriteService.js';
import { deduireDomaine } from './serviceService.js';
import { notifierNouveauTicket } from './notificationService.js';
import { calculerEcheance, niveauSla } from './slaService.js';
import { STATUTS_CLOS, transitionsDuMenu, verifierChangement } from './statutService.js';
import { filtreTicketsVisibles, peutVoirTicket } from './visibiliteService.js';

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

const CHAMPS_CREATION = ['titre', 'description', 'service', 'impact', 'urgence'];

// Lecture d'un ticket et liste : uniquement les champs nécessaires.
// Les pièces jointes sont accessibles sur la fiche, pas dans les listes ni les doublons.
const CHAMPS_FICHE =
  'numero titre description service domaine impact urgence prioriteCalculee prioriteFinale statut dateStatut echeanceSla demandeur technicien createdAt updatedAt dateCloture datePriseEnCharge vuParSupportLe resolution';

// Rôles du support : ils font avancer les tickets (une seule équipe, cadrage 3.1)
const ROLES_SUPPORT = ['GESTIONNAIRE', 'ADMIN'];
const CHAMPS_LISTE = 'numero titre service statut prioriteFinale echeanceSla createdAt';

// Liste minimale de VIGIE-3, sans pagination
const LISTE_MAX = 50;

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
// Une rubrique facultative laissée vide est écrite « Non précisé ».
export function composerDescription(reponses) {
  if (!reponses || typeof reponses !== 'object' || Array.isArray(reponses)) {
    throw new ErreurHttp(400, 'Description : réponses aux trois questions attendues');
  }

  return RUBRIQUES_DESCRIPTION.map(({ champ, intitule, obligatoire }) => {
    const reponse = texte(reponses[champ], {
      libelle: intitule,
      max: REPONSE_MAX,
      obligatoire,
    });

    return `${intitule}\n${reponse || 'Non précisé'}`;
  }).join('\n\n');
}

// Vérifie le corps de POST /api/tickets.
// Le demandeur ne choisit ni la priorité, ni le statut, ni le délai.
export function validerCreation(donnees) {
  if (!donnees || typeof donnees !== 'object' || Array.isArray(donnees)) {
    throw new ErreurHttp(400, 'Données invalides');
  }

  const inconnus = Object.keys(donnees).filter(
    (champ) => !CHAMPS_CREATION.includes(champ),
  );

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

  return {
    titre: texte(donnees.titre, { libelle: 'Titre', max: TITRE_MAX }),
    description: composerDescription(donnees.description),
    service: donnees.service,
    impact: donnees.impact,
    urgence: donnees.urgence,
  };
}

// Construit le document du nouveau ticket.
// Pure (numéro, domaine et date fournis) pour être testée sans base de données.
export function preparerTicket(champs, utilisateur, { numero, domaine, maintenant }) {
  const priorite = calculerPriorite(champs.impact, champs.urgence);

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
    demandeur: utilisateur.id,
    createur: utilisateur.id,
    canal: 'APPLICATION',

    // Première entrée de l'historique : la création
    historique: [
      {
        auteur: utilisateur.id,
        champ: 'statut',
        ancienneValeur: null,
        nouvelleValeur: 'NOUVEAU',
      },
    ],
  };
}

// Délai affiché à l'étape 2 du formulaire, avant la création
export function estimerTicket(impact, urgence, maintenant = new Date()) {
  if (!IMPACTS.includes(impact)) {
    throw new ErreurHttp(400, 'Impact invalide');
  }

  if (!URGENCES.includes(urgence)) {
    throw new ErreurHttp(400, 'Urgence invalide');
  }

  const prioriteCalculee = calculerPriorite(impact, urgence);

  return {
    prioriteCalculee,
    echeanceSla: calculerEcheance(maintenant, prioriteCalculee),
  };
}

// Ajoute la référence affichée (VIG-0042)
function avecReference(ticket) {
  return {
    ...ticket,
    reference: formaterNumero(ticket.numero),
  };
}

// VIGIE-35 : création avec ou sans pièces jointes.
// Seules les métadonnées des fichiers sont conservées dans MongoDB.
export async function creerTicket(donnees, utilisateur, piecesJointes = []) {
  // Tout est vérifié avant de prendre un numéro.
  const champs = validerCreation(donnees);
  let domaine;

  try {
    domaine = await deduireDomaine(champs.service);
  } catch (err) {
    // Un service inconnu dans le formulaire est une donnée invalide.
    throw err.status === 404
      ? new ErreurHttp(400, 'Service inconnu')
      : err;
  }

  const numero = await prochainNumeroTicket();

  const ticket = await Ticket.create({
    ...preparerTicket(champs, utilisateur, {
      numero,
      domaine,
      maintenant: new Date(),
    }),
    piecesJointes,
  });

  // Une panne de notification ne doit pas faire échouer la création
  // d'un ticket qui est déjà enregistré.
  try {
    await notifierNouveauTicket(ticket._id, utilisateur.id);
  } catch (err) {
    console.error('Notification du nouveau ticket impossible :', err);
  }

  return lireTicket(ticket._id, utilisateur);
}

// Prévient ceux qui regardent le ticket, « À traiter » et le pilotage.
// L'événement ne contient jamais de donnée réservée au support.
function signalerModification(
  ticket,
  rooms = [roomTicket(ticket._id), ROOM_SUPPORT, ROOM_PILOTAGE],
) {
  emettre(rooms, 'ticket:modifie', {
    _id: String(ticket._id),
    statut: ticket.statut,
  });
}

// Jalon « Vu par le support » : première ouverture par un GESTIONNAIRE.
async function marquerVuParSupport(ticket, utilisateur) {
  if (utilisateur.role !== 'GESTIONNAIRE' || ticket.vuParSupportLe) return;

  const maintenant = new Date();

  const resultat = await Ticket.updateOne(
    { _id: ticket._id, vuParSupportLe: null },
    { $set: { vuParSupportLe: maintenant } },
  );

  if (resultat.modifiedCount) {
    ticket.vuParSupportLe = maintenant;

    // Seul le demandeur est concerné par l'avancement de sa frise.
    signalerModification(ticket, roomTicket(ticket._id));
  }
}

// Un ticket invisible pour cet utilisateur répond comme un ticket inexistant.
export async function lireTicket(id, utilisateur) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }

  const ticket = await Ticket.findById(id)
    // VIGIE-35 : les pièces jointes sont visibles uniquement sur la fiche du ticket.
    .select(`${CHAMPS_FICHE} suiveurs enCopie historique commentaires piecesJointes`)
    .populate('service', 'nom')
    .populate('commentaires.auteur', 'nom prenom')
    .populate('demandeur', 'nom prenom')
    .populate('technicien', 'nom prenom')
    .populate('resolution.auteur', 'nom prenom')
    .populate('historique.auteur', 'nom prenom')
    .lean();

  if (!ticket || !peutVoirTicket(utilisateur, ticket)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }

  await marquerVuParSupport(ticket, utilisateur);

  // Motif du dernier abandon, affiché à la place de la frise.
  if (ticket.statut === 'ABANDONNE') {
    const abandon = ticket.historique.findLast(
      (entree) =>
        entree.champ === 'statut' &&
        entree.nouvelleValeur === 'ABANDONNE',
    );

    ticket.motifAbandon = abandon?.motif ?? null;
  }

  // Statuts du menu « Changer le statut »
  if (ROLES_SUPPORT.includes(utilisateur.role)) {
    ticket.transitionsPossibles = transitionsDuMenu(ticket.statut);
  }

  // Historique visible par les personnes autorisées à consulter le ticket.
  ticket.historique = masquerConcernes(
    await preparerHistorique(ticket.historique),
    utilisateur,
  );

  // Ces champs servent au contrôle de visibilité, pas à l'affichage.
  delete ticket.suiveurs;
  delete ticket.enCopie;

  return avecReference(ticket);
}

// Écrit une transition uniquement si le ticket est encore dans l'état attendu.
async function appliquerTransition(id, filtre, miseAJour) {
  const ticket = await Ticket.findOneAndUpdate(
    { _id: id, ...filtre },
    miseAJour,
    { returnDocument: 'after' },
  )
    .select('statut')
    .lean();

  if (!ticket) {
    const existe = await Ticket.exists({ _id: id });

    throw existe
      ? new ErreurHttp(
          409,
          'Le ticket a été modifié entre-temps : rechargez-le',
        )
      : new ErreurHttp(404, 'Ticket introuvable');
  }

  signalerModification(ticket);
}

function entreeHistorique(
  utilisateur,
  champ,
  ancienneValeur,
  nouvelleValeur,
  date,
  motif,
) {
  return {
    auteur: utilisateur.id,
    champ,
    ancienneValeur,
    nouvelleValeur,
    motif,
    date,
  };
}

// Menu « Changer le statut » (GESTIONNAIRE, ADMIN)
export async function changerStatut(id, donnees, utilisateur) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }

  const actuel = await Ticket.findById(id).select('statut').lean();

  if (!actuel) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }

  const vers = donnees?.statut;
  const { motif, resolution } = verifierChangement(
    actuel.statut,
    vers,
    donnees ?? {},
  );

  const maintenant = new Date();

  const $set = {
    statut: vers,
    dateStatut: maintenant,
    dateCloture: STATUTS_CLOS.includes(vers) ? maintenant : null,
  };

  if (resolution) {
    $set.resolution = {
      ...resolution,
      auteur: utilisateur.id,
      date: maintenant,
    };
  }

  await appliquerTransition(
    id,
    { statut: actuel.statut },
    {
      $set,
      $push: {
        historique: entreeHistorique(
          utilisateur,
          'statut',
          actuel.statut,
          vers,
          maintenant,
          motif,
        ),
      },
    },
  );

  return lireTicket(id, utilisateur);
}

// « Prendre en charge » : le gestionnaire connecté devient technicien
// et le ticket passe EN_COURS en une seule écriture conditionnelle.
export async function prendreEnCharge(id, utilisateur) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }

  const maintenant = new Date();

  await appliquerTransition(
    id,
    { statut: 'NOUVEAU', technicien: null },
    {
      $set: {
        statut: 'EN_COURS',
        technicien: utilisateur.id,
        dateStatut: maintenant,
        datePriseEnCharge: maintenant,
      },
      $push: {
        historique: {
          $each: [
            entreeHistorique(
              utilisateur,
              'statut',
              'NOUVEAU',
              'EN_COURS',
              maintenant,
            ),
            entreeHistorique(
              utilisateur,
              'technicien',
              null,
              utilisateur.id,
              maintenant,
            ),
          ],
        },
      },
    },
  );

  return lireTicket(id, utilisateur);
}

// Tickets visibles, les plus récents d'abord : « Mes demandes »
export async function listerTickets(utilisateur) {
  const tickets = await Ticket.find(
    filtreTicketsVisibles(utilisateur),
  )
    .select(CHAMPS_LISTE)
    .populate('service', 'nom')
    .sort({ createdAt: -1 })
    .limit(LISTE_MAX)
    .lean();

  return tickets.map(avecReference);
}

// « À traiter » du technicien (VIGIE-31)
const CHAMPS_FILE =
  'numero titre service domaine statut prioriteFinale echeanceSla dateStatut demandeur suiveurs';

const FILE_MAX = 50;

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
  const [
    aPrendre,
    enCours,
    enAttente,
    totalAPrendre,
    totalEnAttente,
  ] = await Promise.all([
    // Nouveaux tickets, classés selon la priorité et l'échéance.
    chercherFile(
      { statut: 'NOUVEAU' },
      { rangPriorite: -1, echeanceSla: 1 },
    ),

    // Tickets en cours attribués au gestionnaire connecté.
    chercherFile(
      { technicien: utilisateur.id, statut: 'EN_COURS' },
      { echeanceSla: 1, rangPriorite: -1 },
    ),

    // Tickets en attente du demandeur.
    chercherFile(
      { statut: 'EN_ATTENTE_DEMANDEUR' },
      { dateStatut: 1 },
    ),

    Ticket.countDocuments({ statut: 'NOUVEAU' }),
    Ticket.countDocuments({ statut: 'EN_ATTENTE_DEMANDEUR' }),
  ]);

  const lignes = (tickets) =>
    tickets.map((ticket) => ligneDeFile(ticket, maintenant));

  const sections = {
    aPrendre: lignes(aPrendre),
    enCours: lignes(enCours),
    enAttente: lignes(enAttente),
  };

  const surveilles = [
    ...sections.aPrendre,
    ...sections.enCours,
  ];

  const compter = (niveau) =>
    surveilles.filter((ligne) => ligne.sla?.niveau === niveau).length;

  return {
    ...sections,

    compteurs: {
      aPrendre: totalAPrendre,
      aPrendreCritiques: sections.aPrendre.filter(
        (ligne) => ligne.prioriteFinale === 'CRITIQUE',
      ).length,
      enCours: sections.enCours.length,
      enRetard: compter('EN_RETARD'),
      echeanceProche: compter('ECHEANCE_PROCHE'),
      enAttente: totalEnAttente,
      attenteLaPlusAncienne: sections.enAttente[0]?.sla?.minutes ?? null,
    },

    minutesParJour: config.sla.fin - config.sla.debut,
  };
}

// Correction du domaine par le support.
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
    await ticket.save();
  } catch (err) {
    if (err instanceof mongoose.Error.VersionError) {
      throw new ErreurHttp(
        409,
        'Le ticket a été modifié entre-temps : rechargez-le',
      );
    }
    throw err;
  }

  return lireTicket(ticket._id, utilisateur);
}

// Requalification de la priorité (VIGIE-5).
// La priorité calculée reste conservée ; seule la priorité finale change.
export function preparerRequalification(
  actuel,
  donnees,
  utilisateur,
  maintenant,
) {
  if (STATUTS_CLOS.includes(actuel.statut)) {
    throw new ErreurHttp(
      409,
      'Ticket clos : la priorité ne peut plus être requalifiée',
    );
  }

  const { priorite, motif } = verifierRequalification(
    actuel.prioriteFinale,
    donnees,
  );

  return {
    filtre: {
      prioriteFinale: actuel.prioriteFinale,
      statut: { $nin: STATUTS_CLOS },
    },

    miseAJour: {
      $set: {
        prioriteFinale: priorite,
        rangPriorite: RANG_PRIORITE[priorite],
        echeanceSla: calculerEcheance(maintenant, priorite),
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

// « Requalifier la priorité » : réservée au support.
export async function requalifierPriorite(id, donnees, utilisateur) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }

  const actuel = await Ticket.findById(id)
    .select('statut prioriteFinale')
    .lean();

  if (!actuel) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }

  const { filtre, miseAJour } = preparerRequalification(
    actuel,
    donnees,
    utilisateur,
    new Date(),
  );

  await appliquerTransition(id, filtre, miseAJour);

  return lireTicket(id, utilisateur);
}
