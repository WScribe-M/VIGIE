import { config } from '../config/env.js';
import { STATUTS } from '../models/constantes.js';
import { Ticket } from '../models/index.js';
import { emettre, ROOM_PILOTAGE, ROOM_SUPPORT, roomTicket } from '../socket/index.js';
import { notifierAlerteSla } from './notificationService.js';
import { alerteAEnvoyer } from './slaService.js';
import { STATUTS_CLOS } from './statutService.js';

// Alertes SLA (VIGIE-20, cadrage 4 et 9.2) : tâche planifiée qui compare chaque ticket ouvert à son
// échéance et signale le passage à l'orange (75 % du délai) puis au rouge (100 %). Elle ne lit que
// des dates : l'échéance est déjà repoussée par la sortie d'« En attente du demandeur ».

// En attente du demandeur : décompte suspendu, aucune alerte. Les tickets clos n'en ont plus.
const STATUTS_SURVEILLES = STATUTS.filter(
  (statut) => statut !== 'EN_ATTENTE_DEMANDEUR' && !STATUTS_CLOS.includes(statut),
);
const CHAMPS = 'statut prioriteFinale echeanceSla dateStatut niveauAlerteSla technicien';

// Une passe : renvoie le nombre d'alertes envoyées. Le modèle, la notification et la diffusion
// s'injectent pour tester la passe sans base de données ni serveur Socket.io.
export async function verifierAlertesSla(
  maintenant = new Date(),
  { modele = Ticket, notifier = notifierAlerteSla, diffuser = emettre } = {},
) {
  // Un ticket déjà ROUGE n'a plus de niveau supérieur : on ne le relit pas
  const tickets = await modele
    .find({
      statut: { $in: STATUTS_SURVEILLES },
      niveauAlerteSla: { $ne: 'ROUGE' },
      echeanceSla: { $ne: null },
    })
    .select(CHAMPS)
    .lean();

  let envoyees = 0;
  for (const ticket of tickets) {
    const niveau = alerteAEnvoyer(ticket, maintenant);
    if (!niveau) continue;
    try {
      // État attendu dans le filtre : si le ticket a été requalifié, repris ou clos depuis la lecture,
      // ou si une autre passe l'a déjà signalé, rien n'est écrit et aucune alerte ne part
      const resultat = await modele.updateOne(
        {
          _id: ticket._id,
          statut: ticket.statut,
          echeanceSla: ticket.echeanceSla,
          niveauAlerteSla: ticket.niveauAlerteSla,
        },
        { $set: { niveauAlerteSla: niveau } },
      );
      if (!resultat.modifiedCount) continue;
      await notifier(ticket._id, niveau, ticket.technicien);
      // Les listes et le pilotage rechargent par l'API : le badge change en direct
      diffuser([roomTicket(ticket._id), ROOM_SUPPORT, ROOM_PILOTAGE], 'ticket:modifie', {
        _id: String(ticket._id),
        statut: ticket.statut,
      });
      envoyees += 1;
    } catch (err) {
      // Un ticket en échec ne doit pas empêcher d'alerter les autres
      console.error(`Alerte SLA impossible pour ${ticket._id} :`, err);
    }
  }
  return envoyees;
}

// Lance la tâche au démarrage du serveur, puis à intervalle régulier (SLA_CHECK_INTERVAL_SECONDS).
// Un seul serveur Node suffit au MVP ; avec plusieurs, le filtre d'état de verifierAlertesSla évite
// déjà les alertes en double.
export function demarrerAlertesSla() {
  let enCours = false;
  const passe = async () => {
    // Une passe lente ne doit pas être doublée par la suivante
    if (enCours) return;
    enCours = true;
    try {
      await verifierAlertesSla();
    } catch (err) {
      console.error('Tâche des alertes SLA en échec :', err);
    } finally {
      enCours = false;
    }
  };
  passe();
  // unref : la tâche ne retient pas le processus à l'arrêt
  return setInterval(passe, config.sla.intervalleAlerteSecondes * 1000).unref();
}
