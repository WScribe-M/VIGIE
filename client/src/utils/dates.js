// Formats de date du design system (docs/design-system.md, « Formats ») : Intl, fr-FR

const JOUR_MOIS = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit' });
const DATE_HEURE = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

// « 11 h » ou « 11 h 30 », avec des espaces insécables
function heure(date) {
  const minutes = date.getMinutes();
  return `${date.getHours()}\u00a0h${minutes ? `\u00a0${String(minutes).padStart(2, '0')}` : ''}`;
}

// Échéance SLA : « le 20/11 à 11 h » (fiche 03 : « Résolution prévue avant le 20/11 à 11 h »)
export function formaterEcheance(valeur) {
  const date = new Date(valeur);
  return `le ${JOUR_MOIS.format(date)} à ${heure(date)}`;
}

// Jour et mois : « 29/11 » (fiche 05 : « Vous pouvez contester jusqu’au 29/11 »)
export function formaterJourMois(valeur) {
  return JOUR_MOIS.format(new Date(valeur));
}

// Métadonnée : « 17 nov. 2026, 10:24 »
export function formaterDateHeure(valeur) {
  return DATE_HEURE.format(new Date(valeur));
}

const ESPACE = '\u00a0';

// Durée en heures ouvrées (délai SLA), arrondie vers le bas pour une liste lisible (décision du
// 20/11) : « 25 min » (minutes exactes sous une heure, là où chaque minute compte), « 3 h » (et non
// 3 h 55), « 2 j ». Vers le bas : on n'annonce jamais plus de temps qu'il n'en reste. L'échéance
// exacte reste sur la fiche et dans l'infobulle du badge.
// `minutesParJour` : longueur d'une journée ouvrée, renvoyée par l'API (9 h par défaut).
export function formaterDureeOuvree(minutes, minutesParJour) {
  if (minutes < 60) return `${minutes}${ESPACE}min`;
  if (minutes < minutesParJour) return `${Math.floor(minutes / 60)}${ESPACE}h`;
  return `${Math.floor(minutes / minutesParJour)}${ESPACE}j`;
}

// Durée calendaire (attente du demandeur) : « 25 min », « 5 h », « 4 j »
export function formaterDuree(minutes) {
  if (minutes < 60) return `${minutes}${ESPACE}min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}${ESPACE}h`;
  return `${Math.floor(minutes / (24 * 60))}${ESPACE}j`;
}

const HEURE_MINUTES = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

// Ancienneté d'un signalement (suggestions de doublons, fiche 03) : « il y a 12 min » dans l'heure,
// « aujourd’hui, 10:24 » dans la journée, sinon « le 17 nov. 2026, 10:24 ».
export function formaterDepuis(valeur, maintenant = new Date()) {
  const date = new Date(valeur);
  const minutes = Math.floor((maintenant - date) / 60000);
  if (minutes < 1) return 'à l’instant';
  if (minutes < 60) return `il y a ${minutes}${ESPACE}min`;
  if (date.toDateString() === maintenant.toDateString()) {
    return `aujourd’hui, ${HEURE_MINUTES.format(date)}`;
  }
  return `le ${formaterDateHeure(date)}`;
}

// Depuis quand un service est dans son état (fiche 10) : « à l’instant », « depuis 09:40 » le jour
// même, sinon « depuis le 14 nov. »
export function formaterDepuisEtat(valeur, maintenant = new Date()) {
  const date = new Date(valeur);
  if (maintenant - date < 60000) return 'à l’instant';
  if (date.toDateString() === maintenant.toDateString()) {
    return `depuis ${HEURE_MINUTES.format(date)}`;
  }
  // JOUR_COURT est défini plus bas : il existe déjà quand la fonction est appelée
  return `depuis le ${JOUR_COURT.format(date)}`;
}

// « Mes demandes » (VIGIE-18, fiche 02) ------------------------------------------------------------

const JOUR_COURT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const MS_PAR_JOUR = 24 * 60 * 60 * 1000;

// Écart en jours calendaires entre deux dates (0 : même jour, 1 : demain, -1 : hier)
function ecartJours(date, maintenant) {
  const minuit = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((minuit(date) - minuit(maintenant)) / MS_PAR_JOUR);
}

// « 14 nov. » (« résolu le 14 nov. »)
export function formaterJourCourt(valeur) {
  return JOUR_COURT.format(new Date(valeur));
}

// Date proche, dite en mots : « aujourd’hui, 10:24 », « hier, 17:15 », « demain, 12:00 »,
// sinon « 17 nov., 10:24 » (fiche 02 : « résolution prévue demain, 12:00 »)
export function formaterJourRelatif(valeur, maintenant = new Date()) {
  const date = new Date(valeur);
  const heure = HEURE_MINUTES.format(date);
  const mots = { [-1]: 'hier', 0: 'aujourd’hui', 1: 'demain' };
  const jour = mots[ecartJours(date, maintenant)] ?? JOUR_COURT.format(date);
  return `${jour}, ${heure}`;
}

// Heure seule le jour même (« 11:02 »), sinon la date en mots (« hier, 11:02 ») : phrase d'accueil
export function formaterHeureOuJour(valeur, maintenant = new Date()) {
  const date = new Date(valeur);
  return ecartJours(date, maintenant) === 0
    ? HEURE_MINUTES.format(date)
    : formaterJourRelatif(date, maintenant);
}

// Ancienneté en jours, pour une carte : « depuis aujourd’hui », « depuis hier », « depuis 4 j »
export function formaterDepuisJours(valeur, maintenant = new Date()) {
  const jours = -ecartJours(new Date(valeur), maintenant);
  if (jours <= 0) return 'depuis aujourd’hui';
  if (jours === 1) return 'depuis hier';
  return `depuis ${jours}${ESPACE}j`;
}

// Dernière connexion (écran Utilisateurs, fiche 12) : « aujourd’hui, 10:20 », « 12 nov., 09:02 »,
// avec l'année si elle n'est pas l'année en cours ; « jamais » pour un compte jamais utilisé
export function formaterDerniereConnexion(valeur, maintenant = new Date()) {
  if (!valeur) return 'jamais';
  const date = new Date(valeur);
  const heureMinutes = HEURE_MINUTES.format(date);
  if (date.toDateString() === maintenant.toDateString()) return `aujourd’hui, ${heureMinutes}`;
  if (date.getFullYear() === maintenant.getFullYear()) {
    return `${JOUR_COURT.format(date)}, ${heureMinutes}`;
  }
  return formaterDateHeure(date);
}

// Durée moyenne du Pilotage (VIGIE-24), en minutes arrondies : « 24 min », « 6 h 40 », « 6 h »
// (format « 1 h 45 » du design system). Une moyenne n'est pas un délai restant : on garde les
// minutes au lieu d'arrondir à l'heure. Les minutes sont ouvrées (décision du 08/12) : au-delà d'une
// journée ouvrée (minutesParJour, 9 h par défaut), « 2 j 5 h ».
export function formaterDureeMoyenne(minutes, minutesParJour) {
  if (minutes < 60) return `${minutes}${ESPACE}min`;
  if (minutes < minutesParJour) {
    const heures = Math.floor(minutes / 60);
    const reste = minutes % 60;
    return reste
      ? `${heures}${ESPACE}h${ESPACE}${String(reste).padStart(2, '0')}`
      : `${heures}${ESPACE}h`;
  }
  const jours = Math.floor(minutes / minutesParJour);
  const resteHeures = Math.floor((minutes % minutesParJour) / 60);
  return resteHeures ? `${jours}${ESPACE}j${ESPACE}${resteHeures}${ESPACE}h` : `${jours}${ESPACE}j`;
}
