import nodemailer from 'nodemailer';
import { config } from '../config/env.js';
import { Ticket, User } from '../models/index.js';
import { formaterNumero } from './numeroService.js';
import { dateLimiteContestation } from './statutService.js';

// E-mails (VIGIE-22) : pour joindre les personnes qui n'ouvrent pas l'application. Seuls deux
// événements envoient un e-mail : une relance (VIGIE-21) et un changement de statut. Toutes les
// autres notifications restent dans l'application.
//
// Règles communes :
// - un e-mail ne contient que le numéro, le titre, le statut du ticket et le lien vers sa fiche :
//   jamais de commentaire, de note interne ni de donnée d'une autre personne ;
// - un compte désactivé ou sans adresse valide ne reçoit rien ;
// - une panne d'envoi est journalisée et ne fait jamais échouer l'action (le statut est déjà
//   enregistré) : les fonctions d'envoi ne lèvent jamais d'erreur.

// Libellés des statuts : les mêmes que client/src/styles/libelles.js (le serveur ne peut pas importer
// le code du client). Un test vérifie que les deux listes restent identiques.
export const LIBELLES_STATUT = {
  NOUVEAU: 'Nouveau',
  EN_COURS: 'En cours',
  EN_ATTENTE_DEMANDEUR: 'En attente du demandeur',
  TERMINE: 'Terminé',
  ABANDONNE: 'Abandonné',
};

const SIGNATURE =
  'Ce message est envoyé automatiquement par VIGIE : merci de ne pas y répondre. ' +
  'Pour échanger avec le support, utilisez la fiche du ticket.';

// Vérification volontairement simple : de quoi écarter une adresse vide ou manifestement fausse
export function adresseValide(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Adresse de la fiche, construite à partir de CLIENT_URL : la même que la route /tickets/:id du client
export function lienTicket(ticketId, urlClient = config.clientUrl) {
  return `${urlClient.replace(/\/+$/, '')}/tickets/${ticketId}`;
}

// « 5 déc. 2026 » : le format de date du design system
function formaterDate(date) {
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(date);
}

function salutation(destinataire) {
  return destinataire.prenom ? `Bonjour ${destinataire.prenom},` : 'Bonjour,';
}

// Changement de statut : les personnes qui suivent le ticket côté demandeur (demandeur, suiveurs,
// personnes en copie), sans doublon et sans l'auteur du changement, qui sait déjà ce qu'il a fait.
// Le technicien n'est pas inclus : il travaille dans l'application, où il est déjà notifié.
export function destinatairesStatut(ticket, auteurId) {
  const personnes = [ticket.demandeur, ...(ticket.suiveurs ?? []), ...(ticket.enCopie ?? [])]
    .filter(Boolean)
    .map(String);
  return [...new Set(personnes)].filter((id) => id !== String(auteurId));
}

// Comptes à qui on peut écrire : actifs et avec une adresse valide. La requête filtre déjà actif,
// on le revérifie ici pour que la règle reste vraie si la requête change.
export function comptesJoignables(comptes) {
  return comptes.filter((compte) => compte.actif !== false && adresseValide(compte.email));
}

// Sujet et texte d'un changement de statut. Pure, pour être testée sans base ni serveur SMTP.
// ticket : numero, titre, statut et, pour un doublon, doublonDe.numero (le ticket principal).
export function composerEmailStatut(ticket, destinataire, lien) {
  const reference = formaterNumero(ticket.numero);
  const statut = LIBELLES_STATUT[ticket.statut];
  const lignes = [
    salutation(destinataire),
    '',
    `Le ticket ${reference} « ${ticket.titre} » est passé au statut « ${statut} ».`,
  ];
  // Un doublon passe Abandonné : sans cette phrase, on croirait la demande annulée
  if (ticket.statut === 'ABANDONNE' && ticket.doublonDe?.numero) {
    lignes.push(
      `Il a été rattaché au ticket ${formaterNumero(ticket.doublonDe.numero)}, que vous suivez désormais.`,
    );
  }
  lignes.push('', `Voir le ticket : ${lien}`, '', SIGNATURE);
  return {
    sujet: `[VIGIE] ${reference} « ${ticket.titre} » : ${statut}`,
    texte: lignes.join('\n'),
  };
}

// Sujet et texte d'une relance, selon ce qui est attendu du demandeur (mêmes mots que la
// notification de la cloche) ; null si le ticket n'est plus dans un statut relancé. Pure.
export function composerEmailRelance(ticket, destinataire, lien) {
  const reference = formaterNumero(ticket.numero);
  let sujet;
  let message;
  if (ticket.statut === 'EN_ATTENTE_DEMANDEUR') {
    sujet = `[VIGIE] ${reference} : le support attend votre réponse`;
    message = `Le support attend votre réponse sur le ticket ${reference} « ${ticket.titre} ». Vous pouvez répondre depuis la fiche du ticket.`;
  } else if (ticket.statut === 'TERMINE') {
    const limite = dateLimiteContestation(ticket.dateCloture);
    sujet = `[VIGIE] ${reference} : le problème est-il résolu ?`;
    message =
      `Le ticket ${reference} « ${ticket.titre} » est terminé. Le problème est-il résolu ?` +
      (limite
        ? ` Si ce n'est pas le cas, vous pouvez contester jusqu'au ${formaterDate(limite)} depuis la fiche du ticket.`
        : '');
  } else {
    return null;
  }
  return {
    sujet,
    texte: [
      salutation(destinataire),
      '',
      message,
      '',
      `Voir le ticket : ${lien}`,
      '',
      SIGNATURE,
    ].join('\n'),
  };
}

// Transport créé une seule fois, au premier envoi. Sans SMTP_HOST : jsonTransport, qui n'envoie rien
// et rend le message en JSON (on l'affiche dans la console).
let transportParDefaut = null;
function transportConfigure() {
  transportParDefaut ??= nodemailer.createTransport(config.email.smtp ?? { jsonTransport: true });
  return transportParDefaut;
}

// Envoie un e-mail à chaque compte, en parallèle : un serveur SMTP lent ne doit pas faire attendre
// les suivants, et un échec n'empêche pas les autres. Renvoie le nombre d'e-mails partis.
async function envoyer(comptes, composer, transport) {
  const resultats = await Promise.allSettled(
    comptes.map(async (compte) => {
      const { sujet, texte } = composer(compte);
      await transport.sendMail({
        from: config.email.expediteur,
        to: compte.email,
        subject: sujet,
        text: texte,
      });
      if (!config.email.smtp) {
        console.info(`E-mail non envoyé (SMTP_HOST vide) à ${compte.email} : ${sujet}`);
      }
    }),
  );
  for (const resultat of resultats) {
    if (resultat.status === 'rejected') {
      console.error('Envoi d’un e-mail impossible :', resultat.reason);
    }
  }
  return resultats.filter((resultat) => resultat.status === 'fulfilled').length;
}

// Changement de statut : e-mail aux personnes concernées (destinatairesStatut). Appelée après
// l'enregistrement du statut, sans l'attendre : la réponse à l'utilisateur ne dépend pas du serveur
// SMTP. Les modèles et le transport s'injectent pour tester sans base de données ni envoi réel.
export async function envoyerEmailsStatut(
  ticketId,
  auteurId,
  { modeles = { Ticket, User }, transport = null } = {},
) {
  try {
    const ticket = await modeles.Ticket.findById(ticketId)
      .select('numero titre statut demandeur suiveurs enCopie doublonDe')
      .populate('doublonDe', 'numero')
      .lean();
    if (!ticket) return 0;
    const ids = destinatairesStatut(ticket, auteurId);
    if (!ids.length) return 0;
    const comptes = await modeles.User.find({ _id: { $in: ids }, actif: true })
      .select('email prenom actif')
      .lean();
    const lien = lienTicket(ticket._id);
    return await envoyer(
      comptesJoignables(comptes),
      (compte) => composerEmailStatut(ticket, compte, lien),
      transport ?? transportConfigure(),
    );
  } catch (err) {
    console.error('E-mails du changement de statut impossibles :', err);
    return 0;
  }
}

// Relance (VIGIE-21) : e-mail au demandeur seul, comme la notification de la cloche
export async function envoyerEmailRelance(
  ticketId,
  demandeurId,
  { modeles = { Ticket, User }, transport = null } = {},
) {
  try {
    const [ticket, demandeur] = await Promise.all([
      modeles.Ticket.findById(ticketId).select('numero titre statut dateCloture').lean(),
      modeles.User.findOne({ _id: demandeurId, actif: true }).select('email prenom actif').lean(),
    ]);
    if (!ticket || !demandeur) return 0;
    const lien = lienTicket(ticket._id);
    // Ticket sorti des statuts relancés entre-temps : rien à envoyer
    if (!composerEmailRelance(ticket, demandeur, lien)) return 0;
    return await envoyer(
      comptesJoignables([demandeur]),
      (compte) => composerEmailRelance(ticket, compte, lien),
      transport ?? transportConfigure(),
    );
  } catch (err) {
    console.error('E-mail de relance impossible :', err);
    return 0;
  }
}
