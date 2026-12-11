import mongoose from 'mongoose';
import { Ticket } from '../models/index.js';
import {
  emettre,
  ROOM_PILOTAGE,
  ROOM_SUPPORT,
  roomsConcernes,
  roomTicket,
} from '../socket/index.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';
import { formaterNumero, lireNumero } from './numeroService.js';
import { STATUTS_CLOS } from './statutService.js';
import { peutVoirTicket } from './visibiliteService.js';

// Doublons à la saisie (VIGIE-15, cadrage 9.3) : pendant qu'un client tape son titre, on lui
// propose les tickets ouverts qui ressemblent au sien ; « Je suis aussi concerné » le rattache
// comme suiveur au lieu de créer un ticket de plus.

// Le panneau apparaît dès 3 caractères et propose 1 à 3 tickets (docs/ecrans/03-creer-un-ticket.md)
export const TITRE_MIN = 3;
export const SUGGESTIONS_MAX = 3;
// Même limite que le titre d'un ticket : au-delà, ce n'est plus un titre
const RECHERCHE_MAX = 120;

// Entrée d'historique d'un rattachement : chaque entrée est un doublon évité (indicateur
// « Doublons évités » du pilotage, VIGIE-32). Un champ à part, et non « suiveurs », pour ne pas
// compter les suiveurs ajoutés autrement (doublon marqué par le support, VIGIE-16 ; copie, VIGIE-28).
export const CHAMP_CONCERNE = 'concerne';

// Le ticket n'est plus clos ni abandonné : seuls ceux-là peuvent être rejoints
const filtreOuvert = { statut: { $nin: STATUTS_CLOS } };

// Prépare le texte de la recherche. Renvoie null s'il est trop court : rien à chercher.
// Les guillemets et le tiret ont un sens pour $text (expression exacte, mot exclu) : un client
// qui tape « wi-fi » ou « "erreur » doit faire une recherche ordinaire, on les remplace par un espace.
export function texteRecherche(titre) {
  if (titre === undefined || titre === null) return null;
  if (typeof titre !== 'string') {
    throw new ErreurHttp(400, 'Titre : texte attendu');
  }
  const propre = titre.slice(0, RECHERCHE_MAX).replace(/["-]/g, ' ').trim();
  return propre.length >= TITRE_MIN ? propre : null;
}

// Plan A du cadrage 9.3 : titre, service, statut et date d'ouverture, rien d'autre.
// Ni description, ni demandeur, ni commentaires, ni pièces jointes, ni nombre de concernés.
// _id ne s'affiche pas : il sert seulement au bouton « Je suis aussi concerné ».
// dejaConcerne : le client suit déjà ce ticket (demandeur, suiveur ou en copie), le bouton est
// alors remplacé par « Vous êtes concerné ».
export function versSuggestion(ticket, utilisateur) {
  return {
    _id: String(ticket._id),
    titre: ticket.titre,
    service: ticket.service ? { nom: ticket.service.nom } : null,
    statut: ticket.statut,
    createdAt: ticket.createdAt,
    dejaConcerne: peutVoirTicket(utilisateur, ticket),
  };
}

// Mots qui ne disent rien du problème : ils ne suffisent pas à rapprocher deux titres
const MOTS_VIDES = new Set(
  'les des une pas sur dans avec pour que qui est mon mes son ses par aux ont sont plus tout tous depuis'.split(
    ' ',
  ),
);

// Mots génériques (VIGIE-55) : tout titre de panne en contient un (« pb avec excel », « Pb VPN »),
// ils ne disent pas de quoi on parle. Écrits sans accent ni majuscule, avec leurs pluriels, car la
// comparaison se fait sur le mot entier, avant de le couper à 5 lettres.
const MOTS_GENERIQUES = new Set(
  'pb pbs probleme problemes souci soucis bug bugs erreur erreurs impossible impossibles marche fonctionne'.split(
    ' ',
  ),
);

// Un mot sans accent ni majuscule ni ponctuation, pour le comparer aux listes ci-dessus
function normaliser(mot) {
  return mot
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

// Texte de la recherche privé de ses mots génériques : MongoDB ne classe alors que sur les mots qui
// décrivent le problème, et ne remplit pas ses 20 candidats avec tous les « Pb … ». Renvoie null si
// rien de significatif ne reste (« Problème », « pb ») : aucun ticket n'est proposé.
export function sansMotsGeneriques(recherche) {
  const reste = recherche
    // Même découpage que racines() : « d'erreur » et « Pb/VPN » sont deux mots, pas un seul
    .split(/[^\p{L}\p{N}]+/u)
    .filter((mot) => mot && !MOTS_GENERIQUES.has(normaliser(mot)))
    .join(' ');
  return reste.length >= TITRE_MIN ? reste : null;
}

// Mots significatifs d'un texte, sans accents ni majuscules, réduits à leurs 5 premières lettres :
// « connexion » et « connexions » se rapprochent, comme le fait la racine de l'index textuel
function racines(texte) {
  return texte
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((mot) => mot.length >= 2 && !MOTS_VIDES.has(mot) && !MOTS_GENERIQUES.has(mot))
    .map((mot) => mot.slice(0, 5));
}

// Le titre du ticket partage-t-il au moins un mot significatif avec la recherche ?
// L'index textuel cherche aussi dans la description (il sert à la recherche de VIGIE-6, et MongoDB
// n'en permet qu'un par collection) : sans ce filtre, taper un nom ferait remonter le titre d'un
// ticket dont seule la description contient ce nom (décision du 20/11 : titre seul).
export function titreCorrespond(titre, recherche) {
  const motsTitre = new Set(racines(titre));
  return racines(recherche).some((mot) => motsTitre.has(mot));
}

// Candidats lus avant le filtre sur le titre : assez pour en garder 3 après
const CANDIDATS_MAX = 20;

// Tickets ouverts dont le titre ressemble au titre saisi, les plus proches d'abord (index textuel
// en français du schéma : racines des mots, mots vides et génériques ignorés), puis filtrés sur le
// titre seul.
// On ne passe pas par filtreTicketsVisibles : le but est justement de montrer des tickets d'autres
// demandeurs. C'est la projection de versSuggestion qui protège leur contenu.
export async function chercherSimilaires(titre, utilisateur) {
  const recherche = sansMotsGeneriques(texteRecherche(titre) ?? '');
  if (!recherche) return [];
  const tickets = await Ticket.find(
    { $text: { $search: recherche }, ...filtreOuvert },
    // demandeur, suiveurs et enCopie ne servent qu'à calculer dejaConcerne : jamais renvoyés
    { score: { $meta: 'textScore' } },
  )
    .select('titre service statut createdAt demandeur suiveurs enCopie')
    .populate('service', 'nom')
    .sort({ score: { $meta: 'textScore' } })
    .limit(CANDIDATS_MAX)
    .lean();
  return tickets
    .filter((ticket) => titreCorrespond(ticket.titre, recherche))
    .slice(0, SUGGESTIONS_MAX)
    .map((ticket) => versSuggestion(ticket, utilisateur));
}

// Vérifie qu'un client peut se déclarer concerné par ce ticket. Pure, pour être testée sans base.
// Renvoie true s'il le suit déjà : le rattachement est alors sans effet (pas compté deux fois).
export function verifierRattachement(ticket, utilisateur) {
  if (!ticket) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  if (STATUTS_CLOS.includes(ticket.statut)) {
    throw new ErreurHttp(409, 'Ce ticket est clos : déclarez un nouveau ticket');
  }
  if (String(ticket.demandeur) === String(utilisateur.id)) {
    throw new ErreurHttp(409, 'Vous avez vous-même déclaré ce ticket');
  }
  return (ticket.suiveurs ?? []).some((id) => String(id) === String(utilisateur.id));
}

// Écriture du rattachement : suiveur ajouté et entrée d'historique, en une seule opération.
// L'état attendu est dans le filtre (CONTRIBUTING, Requêtes MongoDB) : ticket toujours ouvert et
// client pas encore suiveur. Un double clic n'ajoute donc ni deux entrées, ni deux doublons évités.
export function preparerRattachement(id, utilisateur, maintenant) {
  return {
    filtre: {
      _id: id,
      ...filtreOuvert,
      demandeur: { $ne: utilisateur.id },
      suiveurs: { $ne: utilisateur.id },
    },
    miseAJour: {
      $addToSet: { suiveurs: utilisateur.id },
      $push: {
        historique: {
          auteur: utilisateur.id,
          champ: CHAMP_CONCERNE,
          ancienneValeur: null,
          nouvelleValeur: utilisateur.id,
          date: maintenant,
        },
      },
    },
  };
}

// Personnes concernées : le demandeur et les suiveurs (même calcul que « À traiter »)
function resume(ticket) {
  return {
    _id: String(ticket._id),
    reference: formaterNumero(ticket.numero),
    concernes: 1 + (ticket.suiveurs?.length ?? 0),
  };
}

const CHAMPS_RATTACHEMENT = 'numero statut demandeur suiveurs';

// « Je suis aussi concerné » : le client devient suiveur, il voit alors le ticket complet
// (visibiliteService) et en reçoit les notifications. Aucun ticket n'est créé.
// Le nombre de concernés n'est renvoyé qu'ici, une fois le ticket rejoint (cadrage 9.3).
export async function rejoindreTicket(id, utilisateur) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const lire = () => Ticket.findById(id).select(CHAMPS_RATTACHEMENT).lean();
  const actuel = await lire();
  if (verifierRattachement(actuel, utilisateur)) {
    return resume(actuel);
  }

  const { filtre, miseAJour } = preparerRattachement(id, utilisateur, new Date());
  const ticket = await Ticket.findOneAndUpdate(filtre, miseAJour, { returnDocument: 'after' })
    .select(CHAMPS_RATTACHEMENT)
    .lean();
  if (!ticket) {
    // Changé entre la lecture et l'écriture : déjà rejoint (double clic), ou clos entre-temps
    const relu = await lire();
    if (verifierRattachement(relu, utilisateur)) {
      return resume(relu);
    }
    throw new ErreurHttp(409, 'Le ticket a été modifié entre-temps : réessayez');
  }

  const resultat = resume(ticket);
  // Compteur de personnes concernées (cadrage 5) : ni le nom ni l'identifiant du nouveau suiveur
  // « Mes demandes » (VIGIE-18) : le ticket rejoint apparaît chez le nouveau suiveur, et le compteur
  // change chez le demandeur et les autres suiveurs
  // Le pilotage est prévenu aussi : « Doublons évités » change à chaque rattachement
  emettre(
    [roomTicket(ticket._id), ROOM_SUPPORT, ROOM_PILOTAGE, ...roomsConcernes(ticket)],
    'suiveur:ajoute',
    { _id: resultat._id, concernes: resultat.concernes },
  );
  return resultat;
}

// Doublon marqué par le support (VIGIE-16, cadrage 3.1) ------------------------------------------
// Un gestionnaire rattache un ticket à un autre, le ticket principal : le doublon passe ABANDONNE
// avec un lien (doublonDe), et son demandeur et ses suiveurs deviennent suiveurs du principal.

// Entrée d'historique posée sur le ticket principal (« a rattaché VIG-0026 comme doublon »). Elle
// ne compte PAS dans les « doublons évités » du pilotage : le ticket doublon a bien été créé. Seul
// « concerne » (« Je suis aussi concerné ») évite un ticket.
export const CHAMP_DOUBLON = 'doublon';
// Résultats proposés dans la fenêtre « Marquer comme doublon »
const PRINCIPAUX_MAX = 5;
const CHAMPS_PRINCIPAL = 'numero titre statut technicien suiveurs';

// Variantes accentuées d'une lettre : « etage » doit trouver « étage », et « étage » trouver « etage »
const ACCENTS = {
  a: '[aàâä]',
  c: '[cç]',
  e: '[eéèêë]',
  i: '[iîï]',
  o: '[oôö]',
  u: '[uùûü]',
  y: '[yÿ]',
};

// Motif d'un morceau de mot saisi, sans tenir compte des majuscules ni des accents. Le texte est
// littéral : « (VPN » ne doit pas être lu comme une expression.
export function motifSansAccent(mot) {
  return new RegExp(
    mot
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '') // retire les accents de la saisie
      .toLowerCase()
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/[aceiouy]/g, (lettre) => ACCENTS[lettre]),
    'i',
  );
}

// Une option de la fenêtre : « VIG-0024 · VPN inaccessible », « En cours · Mamadou Koné · 9 concernés »
function versPrincipal(ticket) {
  return {
    _id: String(ticket._id),
    reference: formaterNumero(ticket.numero),
    titre: ticket.titre,
    statut: ticket.statut,
    technicien: ticket.technicien ?? null,
    concernes: 1 + (ticket.suiveurs?.length ?? 0),
  };
}

// Tickets ouverts qui peuvent devenir le principal d'un ticket (GESTIONNAIRE, ADMIN). Sans saisie,
// ceux dont le titre ressemble à celui du ticket (décision du 19/11 : même recherche textuelle que
// VIGIE-15, sans la restriction d'affichage du cadrage 9.3, le support voyant déjà tous les
// tickets). Avec une saisie : un numéro (« VIG-0024 », « 24 ») ou des mots du titre.
export async function chercherPrincipaux(id, q, modele = Ticket) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  if (q !== undefined && typeof q !== 'string') {
    throw new ErreurHttp(400, 'Recherche invalide');
  }
  const ticket = await modele.findById(id).select('titre').lean();
  if (!ticket) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const autresOuverts = { _id: { $ne: ticket._id }, ...filtreOuvert };
  const numero = lireNumero(q);
  if (numero !== null) {
    const trouve = await modele
      .findOne({ numero, ...autresOuverts })
      .select(CHAMPS_PRINCIPAL)
      .populate('technicien', 'nom prenom')
      .lean();
    return trouve ? [versPrincipal(trouve)] : [];
  }
  // Saisie du gestionnaire : des morceaux de mots (« impri »), car la liste suit la frappe et l'index
  // texte ne reconnaît que des mots entiers. Chaque morceau doit figurer dans le titre.
  const mots = typeof q === 'string' ? q.trim().slice(0, RECHERCHE_MAX).split(/\s+/) : [];
  if (mots[0]) {
    const tickets = await modele
      .find({
        $and: mots.map((mot) => ({ titre: motifSansAccent(mot) })),
        ...autresOuverts,
      })
      .select(CHAMPS_PRINCIPAL)
      .populate('technicien', 'nom prenom')
      .sort({ numero: -1 })
      .limit(PRINCIPAUX_MAX)
      .lean();
    return tickets.map(versPrincipal);
  }
  // Sans saisie : les tickets au titre proche, par l'index texte (même recherche que VIGIE-15)
  const recherche = texteRecherche(ticket.titre);
  if (!recherche) return [];
  const tickets = await modele
    .find({ $text: { $search: recherche }, ...autresOuverts }, { score: { $meta: 'textScore' } })
    .select(CHAMPS_PRINCIPAL)
    .populate('technicien', 'nom prenom')
    .sort({ score: { $meta: 'textScore' } })
    .limit(PRINCIPAUX_MAX)
    .lean();
  return tickets.map(versPrincipal);
}

// Vérifie qu'un ticket peut être rattaché au principal choisi. Pure, pour être testée sans base.
export function verifierDoublon(doublon, principal) {
  if (!doublon || !principal) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  if (String(doublon._id) === String(principal._id)) {
    throw new ErreurHttp(400, 'Un ticket ne peut pas être le doublon de lui-même');
  }
  if (STATUTS_CLOS.includes(doublon.statut)) {
    throw new ErreurHttp(409, 'Ce ticket est déjà clos');
  }
  if (STATUTS_CLOS.includes(principal.statut)) {
    throw new ErreurHttp(409, 'Le ticket principal est clos : choisissez un ticket ouvert');
  }
}

// Les deux écritures d'un rattachement. Pure (tickets lus et date fournis).
// - doublon : ABANDONNE avec un lien vers le principal ; l'état lu est dans le filtre, donc un
//   double clic ou un collègue qui agit en même temps ne le rattache pas deux fois (409) ;
// - principal : demandeur et suiveurs du doublon ajoutés comme suiveurs ($addToSet : pas de
//   doublon dans la liste), sauf son propre demandeur ; une entrée « doublon » dans l'historique.
// Le motif de l'abandon s'adresse au demandeur du doublon (fiche 05 : « Abandonné : rattaché à
// INC-1015 (doublon). Vous suivez désormais ce ticket. »).
export function preparerDoublon(doublon, principal, utilisateur, maintenant) {
  verifierDoublon(doublon, principal);
  const refPrincipal = formaterNumero(principal.numero);
  const nouveauxSuiveurs = [doublon.demandeur, ...(doublon.suiveurs ?? [])].filter(
    (personne) => String(personne) !== String(principal.demandeur),
  );
  return {
    doublon: {
      filtre: { _id: doublon._id, statut: doublon.statut, doublonDe: null },
      miseAJour: {
        $set: {
          statut: 'ABANDONNE',
          dateStatut: maintenant,
          dateCloture: maintenant,
          doublonDe: principal._id,
        },
        $push: {
          historique: {
            auteur: utilisateur.id,
            champ: 'statut',
            ancienneValeur: doublon.statut,
            nouvelleValeur: 'ABANDONNE',
            motif: `rattaché à ${refPrincipal} (doublon)`,
            date: maintenant,
          },
        },
      },
    },
    principal: {
      filtre: { _id: principal._id },
      miseAJour: {
        $addToSet: { suiveurs: { $each: nouveauxSuiveurs } },
        $push: {
          historique: {
            auteur: utilisateur.id,
            champ: CHAMP_DOUBLON,
            ancienneValeur: null,
            nouvelleValeur: formaterNumero(doublon.numero),
            date: maintenant,
          },
        },
      },
    },
  };
}
