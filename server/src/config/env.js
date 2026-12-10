import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// Le fichier .env est à la racine du dépôt, partagé par le client et le serveur
const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
dotenv.config({ path: path.join(racine, '.env'), quiet: true });

function requis(nom) {
  const valeur = process.env[nom];
  if (!valeur) {
    throw new Error(`Variable d'environnement manquante : ${nom} (voir .env.example)`);
  }
  return valeur;
}

// Coût bcrypt imposé par le cadrage : entre 10 et 12
const bcryptCost = Number(process.env.BCRYPT_COST ?? 12);
if (!Number.isInteger(bcryptCost) || bcryptCost < 10 || bcryptCost > 12) {
  throw new Error('BCRYPT_COST doit être un entier entre 10 et 12');
}

// Heures ouvrées du SLA (cadrage 9.2) : « 09:00 » → minutes depuis minuit
function lireHeure(nom, defaut) {
  const texte = process.env[nom] ?? defaut;
  const resultat = /^(\d{2}):(\d{2})$/.exec(texte);
  if (!resultat || Number(resultat[1]) > 23 || Number(resultat[2]) > 59) {
    throw new Error(`${nom} doit être une heure au format HH:MM`);
  }
  return Number(resultat[1]) * 60 + Number(resultat[2]);
}

// Jours ouvrés : 1 = lundi … 7 = dimanche
const slaJours = (process.env.SLA_WORK_DAYS ?? '1,2,3,4,5').split(',').map(Number);
if (!slaJours.length || slaJours.some((jour) => !Number.isInteger(jour) || jour < 1 || jour > 7)) {
  throw new Error('SLA_WORK_DAYS doit lister des jours de 1 (lundi) à 7 (dimanche)');
}
const slaDebut = lireHeure('SLA_WORK_START', '09:00');
const slaFin = lireHeure('SLA_WORK_END', '18:00');
if (slaFin <= slaDebut) {
  throw new Error('SLA_WORK_END doit être après SLA_WORK_START');
}
// Fréquence de la tâche qui envoie les alertes SLA : une alerte à la minute près suffit
const slaIntervalle = Number(process.env.SLA_CHECK_INTERVAL_SECONDS ?? 60);
if (!Number.isInteger(slaIntervalle) || slaIntervalle < 1) {
  throw new Error('SLA_CHECK_INTERVAL_SECONDS doit être un nombre entier de secondes (minimum 1)');
}

// Part du délai écoulée à partir de laquelle l'échéance est « proche » (alerte orange, cadrage 9.2)
const slaSeuilAlerte = Number(process.env.SLA_WARNING_RATIO ?? 0.75);
if (!(slaSeuilAlerte > 0 && slaSeuilAlerte < 1)) {
  throw new Error('SLA_WARNING_RATIO doit être un nombre entre 0 et 1 (exemple : 0.75)');
}

// Pièces jointes (VIGIE-35, cadrage 9.4) : taille par fichier, nombre par ticket, dossier de stockage
function entierPositif(nom, defaut) {
  const nombre = Number(process.env[nom] ?? defaut);
  if (!Number.isSafeInteger(nombre) || nombre <= 0) {
    throw new Error(`${nom} doit être un entier positif`);
  }
  return nombre;
}
const uploadTailleMaxMo = entierPositif('UPLOAD_MAX_SIZE_MB', 5);
const uploadNombreMax = entierPositif('UPLOAD_MAX_FILES', 5);

// Panne collective (VIGIE-42, cadrage 9.8) : au moins PANNE_SEUIL_TICKETS tickets ouverts sur un même
// service en PANNE_FENETRE_MINUTES minutes. Valeurs de départ (19/11), à ajuster avec les données.
const panneSeuil = entierPositif('PANNE_SEUIL_TICKETS', 5);
const panneFenetre = entierPositif('PANNE_FENETRE_MINUTES', 30);

// Relances (VIGIE-21) : jours calendaires sans réponse avant de relancer le demandeur (3 par défaut)
const relanceDelai = Number(process.env.REMINDER_DELAY_DAYS ?? 3);
if (!Number.isInteger(relanceDelai) || relanceDelai < 1) {
  throw new Error('REMINDER_DELAY_DAYS doit être un nombre entier de jours (minimum 1)');
}

// E-mails (VIGIE-22, cadrage 9.5) : serveur SMTP lu dans le .env, pour en changer sans toucher au code
// (Mailtrap en développement et pour la démo). Sans SMTP_HOST, aucun e-mail ne part : ils sont
// seulement affichés dans la console, pour qu'aucun poste de développement n'écrive à de vraies
// personnes par erreur.
const smtpHote = process.env.SMTP_HOST?.trim();
const smtpPort = entierPositif('SMTP_PORT', 587);

// Issue Jira depuis un ticket (VIGIE-54) : l'intégration n'est active que si l'adresse, l'e-mail, le
// jeton d'API et le projet sont renseignés. Préfixe JIRA_DEV_ : ces variables désignent le Jira de
// l'équipe de développement, et ne se confondent pas avec un JIRA_TOKEN personnel de l'environnement.
const jiraUrl = process.env.JIRA_DEV_URL?.trim().replace(/\/+$/, '');
const jiraEmail = process.env.JIRA_DEV_EMAIL?.trim();
const jiraJeton = process.env.JIRA_DEV_TOKEN?.trim();
const jiraProjet = process.env.JIRA_DEV_PROJET?.trim();
const jira =
  jiraUrl && jiraEmail && jiraJeton && jiraProjet
    ? {
        url: jiraUrl,
        email: jiraEmail,
        jeton: jiraJeton,
        projet: jiraProjet,
        typeIssue: process.env.JIRA_DEV_TYPE_ISSUE?.trim() || 'Bug',
      }
    : null;

export const config = {
  port: Number(process.env.PORT ?? 3000),
  clientUrl: process.env.CLIENT_URL ?? 'http://localhost:5173',
  mongodbUri: requis('MONGODB_URI'),
  jwtSecret: requis('JWT_SECRET'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '8h',
  bcryptCost,
  upload: {
    tailleMaxMo: uploadTailleMaxMo,
    nombreMax: uploadNombreMax,
    // Chemin stable, indépendant du dossier depuis lequel Node.js est lancé
    dossier: path.resolve(racine, process.env.UPLOAD_DIR ?? 'uploads', 'tickets'),
  },
  sla: {
    jours: slaJours,
    debut: slaDebut,
    fin: slaFin,
    seuilAlerte: slaSeuilAlerte,
    intervalleAlerteSecondes: slaIntervalle,
  },
  relance: { delaiJours: relanceDelai },
  panne: { seuilTickets: panneSeuil, fenetreMinutes: panneFenetre },
  email: {
    smtp: smtpHote
      ? {
          host: smtpHote,
          port: smtpPort,
          // 465 : connexion chiffrée dès le départ ; les autres ports passent en TLS ensuite
          secure: smtpPort === 465,
          auth: process.env.SMTP_USER
            ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? '' }
            : undefined,
        }
      : null,
    expediteur: process.env.MAIL_FROM || 'VIGIE <no-reply@vigie.local>',
  },
  jira,
};
