import { STATUTS } from '../models/constantes.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';

// Cycle de vie d'un ticket (cadrage 3.1) : statut actuel → statuts possibles.
// Aucun retour vers NOUVEAU ; ABANDONNE est définitif.
export const TRANSITIONS = {
  NOUVEAU: ['EN_COURS', 'ABANDONNE'],
  EN_COURS: ['EN_ATTENTE_DEMANDEUR', 'TERMINE', 'ABANDONNE'],
  EN_ATTENTE_DEMANDEUR: ['EN_COURS', 'TERMINE', 'ABANDONNE'],
  TERMINE: ['EN_COURS'],
  ABANDONNE: [],
};

// Passages qui ont leur propre action, et non le menu « Changer le statut » :
// ils posent d'autres champs (technicien, réouverture) avec leurs propres règles.
const AUTRES_ACTIONS = {
  'NOUVEAU>EN_COURS': 'Utilisez « Prendre en charge »',
  'TERMINE>EN_COURS': 'Utilisez « Rouvrir le ticket »',
};

export const STATUTS_CLOS = ['TERMINE', 'ABANDONNE'];
const TEXTE_MAX = 500;

// Statuts proposés dans le menu « Changer le statut » de la fiche gestionnaire
export function transitionsDuMenu(statut) {
  return (TRANSITIONS[statut] ?? []).filter((vers) => !AUTRES_ACTIONS[`${statut}>${vers}`]);
}

function texte(valeur, libelle, obligatoire) {
  if (valeur === undefined || valeur === null || valeur === '') {
    if (obligatoire) throw new ErreurHttp(400, `${libelle} obligatoire`);
    return undefined;
  }
  if (typeof valeur !== 'string') {
    throw new ErreurHttp(400, `${libelle} : texte attendu`);
  }
  const propre = valeur.trim();
  if (obligatoire && !propre) throw new ErreurHttp(400, `${libelle} obligatoire`);
  if (propre.length > TEXTE_MAX) {
    throw new ErreurHttp(400, `${libelle} : ${TEXTE_MAX} caractères au maximum`);
  }
  return propre || undefined;
}

// Vérifie un changement demandé par le menu et renvoie ce qu'il faut enregistrer.
// Abandon : motif obligatoire. Terminé : cause et solution obligatoires (cadrage 9.9).
export function verifierChangement(depuis, vers, donnees = {}) {
  if (!STATUTS.includes(vers)) {
    throw new ErreurHttp(400, 'Statut invalide');
  }
  const autreAction = AUTRES_ACTIONS[`${depuis}>${vers}`];
  if (autreAction) {
    throw new ErreurHttp(400, autreAction);
  }
  if (!transitionsDuMenu(depuis).includes(vers)) {
    throw new ErreurHttp(400, 'Transition de statut non autorisée');
  }

  const motif = texte(donnees.motif, 'Motif', vers === 'ABANDONNE');
  if (vers !== 'TERMINE') {
    return { motif };
  }
  return {
    motif,
    resolution: {
      cause: texte(donnees.cause, 'Cause', true),
      solution: texte(donnees.solution, 'Solution', true),
    },
  };
}

// Contestation (VIGIE-30, cadrage 3.1) : le demandeur peut rouvrir un ticket terminé pendant
// 15 jours, comptés depuis la dernière clôture (dateCloture, cadrage 9.11). Passé ce délai, il crée
// un nouveau ticket ; le support peut toujours rouvrir, avec un motif.
export const DELAI_CONTESTATION_JOURS = 15;
const MS_PAR_JOUR = 24 * 60 * 60 * 1000;
// Même minimum que le motif de requalification (fiche 05, parcours 3)
export const MOTIF_REOUVERTURE_MIN = 10;
const MESSAGE_MOTIF_REOUVERTURE = `Indiquez ce qui ne fonctionne toujours pas (${MOTIF_REOUVERTURE_MIN} caractères minimum).`;

// Dernier instant où le demandeur peut encore contester (jours calendaires, pas ouvrés)
export function dateLimiteContestation(dateCloture) {
  if (!dateCloture) return null;
  return new Date(new Date(dateCloture).getTime() + DELAI_CONTESTATION_JOURS * MS_PAR_JOUR);
}

// Note de satisfaction (VIGIE-25, décision du 09/12) : le demandeur note pendant une semaine,
// comptée comme la contestation depuis la dernière clôture. Une réouverture efface la note : la
// clôture suivante ouvre une nouvelle semaine.
export const DELAI_SATISFACTION_JOURS = 7;

// Dernier instant où le demandeur peut encore noter (jours calendaires, pas ouvrés)
export function dateLimiteSatisfaction(dateCloture) {
  if (!dateCloture) return null;
  return new Date(new Date(dateCloture).getTime() + DELAI_SATISFACTION_JOURS * MS_PAR_JOUR);
}

// La note se corrige tant que le demandeur reste sur la fiche (décision du 09/12) : le serveur, qui
// ne voit pas la page, l'accepte pendant 10 minutes après la première note. La fenêtre part de la
// première note : une modification ne la prolonge pas, sinon la note ne serait jamais définitive.
export const DELAI_MODIFICATION_SATISFACTION_MINUTES = 10;
const MS_PAR_MINUTE = 60 * 1000;

// Première note la plus ancienne encore modifiable à cet instant (condition du filtre de mise à jour)
export function premiereNoteMinPourModifier(maintenant) {
  return new Date(maintenant.getTime() - DELAI_MODIFICATION_SATISFACTION_MINUTES * MS_PAR_MINUTE);
}

// La note déjà donnée peut-elle encore être remplacée ?
export function peutModifierNote(ticket, maintenant = new Date()) {
  if (ticket.satisfaction == null || !ticket.dateSatisfaction) return false;
  return new Date(ticket.dateSatisfaction) >= premiereNoteMinPourModifier(maintenant);
}

// Plus ancienne clôture encore notable à cet instant : sert de condition dans le filtre de la mise
// à jour (dateCloture >= limite), pour que la base refuse elle aussi une note hors délai
export function clotureMinPourNoter(maintenant) {
  return new Date(maintenant.getTime() - DELAI_SATISFACTION_JOURS * MS_PAR_JOUR);
}

// Les étoiles sont-elles proposées à cet utilisateur ? Le demandeur seul (CLIENT), sur un ticket
// terminé pas encore noté (la note est définitive), dans la semaine qui suit la clôture.
export function peutNoter(ticket, utilisateur, maintenant = new Date()) {
  if (utilisateur.role !== 'CLIENT' || ticket.statut !== 'TERMINE') return false;
  const demandeur = ticket.demandeur?._id ?? ticket.demandeur;
  if (String(demandeur) !== String(utilisateur.id)) return false;
  if (ticket.satisfaction != null) return false;
  const limite = dateLimiteSatisfaction(ticket.dateCloture);
  return Boolean(limite) && maintenant <= limite;
}

// Le bouton « Contester » est-il proposé à cet utilisateur ? Le demandeur seul (pas un suiveur),
// sur un ticket terminé, dans le délai. Calculé par le serveur, qui seul fait foi.
export function peutContester(ticket, utilisateur, maintenant = new Date()) {
  if (utilisateur.role !== 'CLIENT' || ticket.statut !== 'TERMINE') return false;
  const demandeur = ticket.demandeur?._id ?? ticket.demandeur;
  if (String(demandeur) !== String(utilisateur.id)) return false;
  const limite = dateLimiteContestation(ticket.dateCloture);
  return Boolean(limite) && maintenant <= limite;
}

// Vérifie une réouverture et renvoie le motif nettoyé. Le demandeur conteste dans le délai, le
// support rouvre à tout moment ; seul un ticket TERMINE se rouvre (ABANDONNE est définitif).
export function verifierReouverture(ticket, donnees, utilisateur, maintenant = new Date()) {
  if (ticket.statut !== 'TERMINE') {
    throw new ErreurHttp(409, 'Seul un ticket terminé peut être rouvert');
  }
  if (utilisateur.role === 'CLIENT' && !peutContester(ticket, utilisateur, maintenant)) {
    const demandeur = ticket.demandeur?._id ?? ticket.demandeur;
    throw new ErreurHttp(
      403,
      String(demandeur) === String(utilisateur.id)
        ? `Le délai de contestation de ${DELAI_CONTESTATION_JOURS} jours est dépassé : créez un nouveau ticket`
        : 'Seul le demandeur peut contester ce ticket',
    );
  }
  const motif = donnees?.motif;
  if (motif !== undefined && motif !== null && typeof motif !== 'string') {
    throw new ErreurHttp(400, 'Motif : texte attendu');
  }
  const propre = (motif ?? '').trim();
  if (propre.length < MOTIF_REOUVERTURE_MIN) {
    throw new ErreurHttp(400, MESSAGE_MOTIF_REOUVERTURE);
  }
  if (propre.length > TEXTE_MAX) {
    throw new ErreurHttp(400, `Motif : ${TEXTE_MAX} caractères au maximum`);
  }
  return propre;
}
