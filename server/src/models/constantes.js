// Valeurs autorisées, issues du dossier de cadrage

export const ROLES = ['ADMIN', 'GESTIONNAIRE', 'CLIENT', 'LECTEUR'];

// Le support qui prend les tickets en charge (la charge du Pilotage le liste, même sans ticket)
export const ROLE_GESTIONNAIRE = 'GESTIONNAIRE';

export const STATUTS = ['NOUVEAU', 'EN_COURS', 'EN_ATTENTE_DEMANDEUR', 'TERMINE', 'ABANDONNE'];

// Résolu pour de bon : les statistiques de résolution ne comptent que lui (un abandon n'est pas une résolution)
export const STATUT_TERMINE = 'TERMINE';

// Tickets portés par un technicien : en cours, ou en attente d'une réponse du demandeur (il en reste
// responsable). NOUVEAU n'a pas de technicien ; TERMINE et ABANDONNE ne pèsent plus sur sa charge.
export const STATUTS_EN_CHARGE = ['EN_COURS', 'EN_ATTENTE_DEMANDEUR'];

// Impact : moi seul / mon équipe / toute l'entreprise
export const IMPACTS = ['FAIBLE', 'MOYEN', 'FORT'];

// Urgence : je peux continuer / mode dégradé / je suis bloqué
export const URGENCES = ['FAIBLE', 'MOYENNE', 'HAUTE'];

export const PRIORITES = ['BASSE', 'MOYENNE', 'HAUTE', 'CRITIQUE'];

// Rang numérique de chaque priorité : stockées en texte, les priorités se trieraient
// par ordre alphabétique (BASSE, CRITIQUE, HAUTE, MOYENNE). On trie donc sur ce rang.
export const RANG_PRIORITE = { BASSE: 1, MOYENNE: 2, HAUTE: 3, CRITIQUE: 4 };

// Dernière alerte SLA envoyée pour un ticket : la tâche planifiée n'alerte qu'au changement
export const NIVEAUX_ALERTE_SLA = ['AUCUNE', 'ORANGE', 'ROUGE'];

export const DOMAINES = [
  'RESEAU',
  'INFRASTRUCTURE',
  'APPLICATIF',
  'BASE_DE_DONNEES',
  'A_QUALIFIER',
];

// Canal d'origine : APPLICATION quand le demandeur crée lui-même le ticket
export const CANAUX = ['APPLICATION', 'TELEPHONE', 'EMAIL', 'DIRECT'];

// Champs tracés dans l'historique d'un ticket (VIGIE-9) : statut, assignation, priorité, domaine
// concerne : un client s'est déclaré concerné par un doublon à la saisie (VIGIE-15)
// doublon : le support a rattaché un autre ticket à celui-ci comme doublon (VIGIE-16)
export const CHAMPS_HISTORIQUE = [
  'statut',
  'technicien',
  'priorite',
  'domaine',
  'concerne',
  'doublon',
  // Issue Jira créée pour l'équipe de développement (VIGIE-54) : nouvelleValeur = sa clé (PROJ-123)
  'jira',
];

export const TYPES_NOTIFICATION = [
  'NOUVEAU_TICKET',
  // Un gestionnaire a créé un ticket au nom de ce demandeur (VIGIE-14)
  'TICKET_CREE_POUR_VOUS',
  // Un collègue a été ajouté en copie à la création d'un ticket (VIGIE-28).
  'TICKET_EN_COPIE',
  // Le ticket d'un demandeur a été rattaché à un autre comme doublon (VIGIE-16)
  'TICKET_RATTACHE',
  'TICKET_MIS_A_JOUR',
  'CHANGEMENT_STATUT',
  'NOUVEAU_COMMENTAIRE',
  'ATTENTE_REPONSE',
  'TICKET_TERMINE',
  'TICKET_CONTESTE',
  'ALERTE_SLA',
  'RELANCE',
  // Un service a été déclaré perturbé, puis rétabli, par le support (VIGIE-42, décision du 10/12) :
  // tous les CLIENT actifs sont prévenus (une seule entreprise : la panne les concerne tous)
  'SERVICE_PERTURBE',
  'SERVICE_RETABLI',
];

export const NOM_SERVICE_AUTRE = 'Autre / je ne sais pas';

// État d'un service (VIGIE-42, cadrage 9.8) : PERTURBE seulement quand un GESTIONNAIRE ou un ADMIN
// a confirmé la panne avec un message public. La détection automatique n'alerte que le support.
export const ETATS_SERVICE = ['OPERATIONNEL', 'PERTURBE'];
