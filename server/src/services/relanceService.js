import { config } from '../config/env.js';
import { Ticket } from '../models/index.js';
import { emettre, roomTicket } from '../socket/index.js';
import { envoyerEmailRelance } from './emailService.js';
import { notifierRelance } from './notificationService.js';
import { dateLimiteContestation, DELAI_CONTESTATION_JOURS } from './statutService.js';

// Relances automatiques (VIGIE-21, cadrage 3.1 et 9.10) : quand un ticket attend le demandeur depuis
// REMINDER_DELAY_DAYS jours (3 par défaut), une notification « Relance » lui est envoyée. Une seule
// relance par entrée dans le statut : derniereRelance est comparée à dateStatut. La tâche ne touche
// jamais au statut : aucun ticket n'est verrouillé, clôturé ou abandonné automatiquement.

// En attente du demandeur : sa réponse est attendue. Terminé : il confirme ou conteste.
export const STATUTS_RELANCES = ['EN_ATTENTE_DEMANDEUR', 'TERMINE'];
const MS_PAR_JOUR = 24 * 60 * 60 * 1000;
// Une relance annoncée « le JJ/MM » : un passage tous les quarts d'heure suffit largement
const INTERVALLE_MINUTES = 15;
const CHAMPS = 'statut dateStatut dateCloture derniereRelance demandeur';

// Date à laquelle le ticket sera relancé, ou null s'il ne le sera pas (ou plus) dans ce statut.
// Les jours sont calendaires, comme le délai de contestation : on relance une personne, pas un SLA.
export function dateRelance(ticket, delaiJours = config.relance.delaiJours) {
  if (!STATUTS_RELANCES.includes(ticket.statut) || !ticket.dateStatut) return null;
  // Déjà relancé depuis l'entrée dans ce statut : une seule relance
  if (ticket.derniereRelance && ticket.derniereRelance >= ticket.dateStatut) return null;
  const date = new Date(new Date(ticket.dateStatut).getTime() + delaiJours * MS_PAR_JOUR);
  // Terminé : inutile d'inviter à contester quand le délai de 15 jours sera passé
  if (ticket.statut === 'TERMINE') {
    const limite = dateLimiteContestation(ticket.dateCloture);
    if (!limite || date >= limite) return null;
  }
  return date;
}

// Règle pure, testée sans base : la relance est-elle due à cet instant ?
export function relanceDue(
  ticket,
  maintenant = new Date(),
  delaiJours = config.relance.delaiJours,
) {
  const date = dateRelance(ticket, delaiJours);
  if (!date || date > maintenant) return false;
  // Terminé : le demandeur peut-il encore contester ? (serveur arrêté pendant plusieurs jours)
  return ticket.statut !== 'TERMINE' || maintenant < dateLimiteContestation(ticket.dateCloture);
}

// Une relance prévient le demandeur dans l'application puis par e-mail (VIGIE-22). L'e-mail n'est pas
// attendu : un serveur SMTP lent ne doit pas retarder les relances suivantes, et envoyerEmailRelance
// journalise elle-même ses échecs.
async function relancerDemandeur(ticketId, demandeurId) {
  await notifierRelance(ticketId, demandeurId);
  envoyerEmailRelance(ticketId, demandeurId);
}

// Une passe : renvoie le nombre de relances envoyées. Le modèle, la notification et la diffusion
// s'injectent pour tester la passe sans base de données ni serveur Socket.io.
export async function verifierRelances(
  maintenant = new Date(),
  {
    modele = Ticket,
    notifier = relancerDemandeur,
    diffuser = emettre,
    delaiJours = config.relance.delaiJours,
  } = {},
) {
  const limite = new Date(maintenant.getTime() - delaiJours * MS_PAR_JOUR);
  // L'index { statut, dateStatut } sert cette requête. Les tickets terminés depuis plus de 15 jours
  // ne sont plus relus : ils ne peuvent plus être contestés.
  const tickets = await modele
    .find({
      statut: { $in: STATUTS_RELANCES },
      dateStatut: { $lte: limite },
      $or: [
        { statut: 'EN_ATTENTE_DEMANDEUR' },
        {
          dateCloture: {
            $gt: new Date(maintenant.getTime() - DELAI_CONTESTATION_JOURS * MS_PAR_JOUR),
          },
        },
      ],
    })
    .select(CHAMPS)
    .lean();

  let envoyees = 0;
  for (const ticket of tickets) {
    if (!relanceDue(ticket, maintenant, delaiJours)) continue;
    try {
      // État attendu dans le filtre : si le demandeur a répondu, si le ticket a changé de statut ou si
      // une autre passe l'a déjà relancé, rien n'est écrit et aucune relance ne part
      const resultat = await modele.updateOne(
        {
          _id: ticket._id,
          statut: ticket.statut,
          dateStatut: ticket.dateStatut,
          derniereRelance: ticket.derniereRelance ?? null,
        },
        { $set: { derniereRelance: maintenant } },
      );
      if (!resultat.modifiedCount) continue;
      await notifier(ticket._id, ticket.demandeur);
      // La fiche du demandeur se recharge : la phrase « nous vous relancerons le JJ/MM » disparaît
      diffuser(roomTicket(ticket._id), 'ticket:modifie', {
        _id: String(ticket._id),
        statut: ticket.statut,
      });
      envoyees += 1;
    } catch (err) {
      // Un ticket en échec ne doit pas empêcher de relancer les autres
      console.error(`Relance impossible pour ${ticket._id} :`, err);
    }
  }
  return envoyees;
}

// Lance la tâche au démarrage du serveur, puis tous les quarts d'heure. Avec plusieurs serveurs, le
// filtre d'état de verifierRelances évite déjà les relances en double.
export function demarrerRelances() {
  let enCours = false;
  const passe = async () => {
    // Une passe lente ne doit pas être doublée par la suivante
    if (enCours) return;
    enCours = true;
    try {
      await verifierRelances();
    } catch (err) {
      console.error('Tâche des relances en échec :', err);
    } finally {
      enCours = false;
    }
  };
  passe();
  // unref : la tâche ne retient pas le processus à l'arrêt
  return setInterval(passe, INTERVALLE_MINUTES * 60 * 1000).unref();
}
