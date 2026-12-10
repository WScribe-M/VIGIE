import mongoose from 'mongoose';
import { config } from '../config/env.js';
import { Ticket } from '../models/index.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';
import { formaterNumero } from './numeroService.js';
import { lireTicket, signalerModification } from './ticketService.js';

// Issue Jira depuis un ticket (VIGIE-54) : quand un incident demande un correctif de l'équipe de
// développement, le support crée l'issue sans ressaisie et VIGIE garde le lien.
// - l'issue ne contient ni note interne ni donnée personnelle du demandeur (nom, e-mail) : seulement
//   la référence, le titre, la description, le service, la priorité et le lien vers la fiche ;
// - une issue est créée automatiquement à chaque nouveau ticket (décision du 10/12/2026) ; le bouton
//   ne sert plus qu'à réessayer quand Jira a échoué à ce moment-là ;
// - une seule issue par ticket (409), avec une entrée d'historique « jira » ;
// - Jira indisponible ou qui refuse : rien n'est enregistré sur le ticket.
// L'appel à Jira (clientJira) s'injecte pour tester sans réseau.

const STATUTS_CLOS = ['TERMINE', 'ABANDONNE'];

// Libellés des priorités : les mêmes que client/src/styles/libelles.js (le serveur ne peut pas
// importer le code du client), pour que l'équipe de développement lise « Haute », pas « HAUTE »
const LIBELLES_PRIORITE = {
  BASSE: 'Basse',
  MOYENNE: 'Moyenne',
  HAUTE: 'Haute',
  CRITIQUE: 'Critique',
};

// Un paragraphe au format de document d'Atlassian (ADF), exigé par l'API REST v3 de Jira
function paragraphe(...morceaux) {
  return { type: 'paragraph', content: morceaux.filter((morceau) => morceau.text) };
}
const texte = (text, gras = false) => ({
  type: 'text',
  text,
  ...(gras && { marks: [{ type: 'strong' }] }),
});

/**
 * Corps de la requête de création d'issue. Pure : seulement des champs choisis un par un, jamais le
 * ticket entier, pour qu'aucune note interne ni donnée du demandeur ne parte par erreur.
 * @param ticket  { _id, numero, titre, description, service: { nom }, prioriteFinale }
 */
export function composerIssue(ticket, { projet, typeIssue, clientUrl }) {
  const reference = formaterNumero(ticket.numero);
  const lien = `${clientUrl}/tickets/${ticket._id}`;
  return {
    fields: {
      project: { key: projet },
      issuetype: { name: typeIssue },
      // Jira limite le résumé à 255 caractères ; le titre VIGIE en fait 120 au plus
      summary: `${reference} · ${ticket.titre}`.slice(0, 255),
      description: {
        type: 'doc',
        version: 1,
        content: [
          ...ticket.description
            .split(/\n+/)
            .filter((ligne) => ligne.trim())
            .map((ligne) => paragraphe(texte(ligne))),
          paragraphe(texte('Service : ', true), texte(ticket.service?.nom ?? '—')),
          paragraphe(
            texte('Priorité : ', true),
            texte(LIBELLES_PRIORITE[ticket.prioriteFinale] ?? ticket.prioriteFinale),
          ),
          {
            type: 'paragraph',
            content: [
              texte('Ticket VIGIE : ', true),
              { type: 'text', text: reference, marks: [{ type: 'link', attrs: { href: lien } }] },
            ],
          },
        ],
      },
    },
  };
}

// Appel réel à l'API REST de Jira (Node 22 : fetch intégré), authentification Basic e-mail:jeton.
// Renvoie { cle, url } ; lève une erreur si Jira ne répond pas ou refuse.
export async function appelerJira(corps, jira = config.jira) {
  const reponse = await fetch(`${jira.url}/rest/api/3/issue`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${jira.email}:${jira.jeton}`).toString('base64')}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(corps),
    // Pas d'attente sans fin si Jira ne répond pas
    signal: AbortSignal.timeout(10000),
  });
  if (!reponse.ok) {
    // Le détail (champ refusé, droits) est utile au développeur, jamais renvoyé au navigateur
    throw new Error(`Jira a répondu ${reponse.status} : ${await reponse.text()}`);
  }
  const { key } = await reponse.json();
  return { cle: key, url: `${jira.url}/browse/${key}` };
}

// « Créer une issue Jira » (GESTIONNAIRE, ADMIN). Vérifie tout avant d'appeler Jira, pour ne pas
// créer d'issue qu'on ne pourrait pas lier au ticket.
export async function creerIssueJira(
  id,
  utilisateur,
  {
    jira = config.jira,
    clientJira = appelerJira,
    maintenant = new Date(),
    modeles = { Ticket },
    automatique = false,
  } = {},
) {
  if (!jira) {
    throw new ErreurHttp(400, 'L’intégration Jira n’est pas configurée');
  }
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  const ticket = await modeles.Ticket.findById(id)
    .select('numero titre description service prioriteFinale statut jiraIssue')
    .populate('service', 'nom')
    .lean();
  if (!ticket) {
    throw new ErreurHttp(404, 'Ticket introuvable');
  }
  if (ticket.jiraIssue) {
    throw new ErreurHttp(409, `Ce ticket a déjà une issue Jira (${ticket.jiraIssue.cle})`);
  }
  if (STATUTS_CLOS.includes(ticket.statut)) {
    throw new ErreurHttp(400, 'Un ticket clos ne peut plus être transmis à Jira');
  }

  let issue;
  try {
    issue = await clientJira(composerIssue(ticket, { ...jira, clientUrl: config.clientUrl }), jira);
  } catch (err) {
    console.error('Création de l’issue Jira impossible :', err);
    // 502 : la panne vient de Jira, pas de la requête (seul code hors de la liste d'AGENTS.md)
    throw new ErreurHttp(502, 'Jira est indisponible ou a refusé la demande. Réessayez plus tard.');
  }

  // État attendu dans le filtre (jiraIssue absent) : deux créations simultanées ne lient qu'une
  // issue, la seconde reçoit 409 (son issue reste dans Jira, à supprimer à la main, cas très rare)
  const lie = await modeles.Ticket.findOneAndUpdate(
    { _id: id, jiraIssue: null },
    {
      $set: { jiraIssue: issue },
      $push: {
        historique: {
          auteur: utilisateur.id,
          champ: 'jira',
          // AUTOMATIQUE : créée à l'ouverture du ticket, sans clic du support (décision du 10/12)
          ancienneValeur: automatique ? 'AUTOMATIQUE' : null,
          nouvelleValeur: issue.cle,
          date: maintenant,
        },
      },
    },
    { returnDocument: 'after' },
  )
    .select('statut demandeur suiveurs enCopie')
    .lean();
  if (!lie) {
    throw new ErreurHttp(409, 'Ce ticket a déjà une issue Jira');
  }
  return lie;
}

// Création automatique à chaque nouveau ticket (décision du 10/12/2026) : lancée après la réponse
// au demandeur, elle ne retarde ni ne fait échouer la création du ticket. Si Jira échoue, le ticket
// reste sans issue et le support garde le bouton « Créer une issue Jira » pour réessayer.
export async function transmettreAutomatiquement(id, utilisateur, options = {}) {
  if (!('jira' in options ? options.jira : config.jira)) return;
  try {
    const ticket = await creerIssueJira(id, utilisateur, { ...options, automatique: true });
    signalerModification(ticket);
  } catch (err) {
    console.error('Issue Jira automatique non créée :', err.message);
  }
}

// Point d'entrée de la route : création, diffusion (la fiche ouverte ailleurs se recharge), fiche
export async function transmettreAJira(id, utilisateur) {
  const ticket = await creerIssueJira(id, utilisateur);
  signalerModification(ticket);
  return lireTicket(id, utilisateur);
}
