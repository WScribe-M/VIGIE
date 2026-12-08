import { Ticket } from '../models/index.js';
import { STATUTS } from '../models/constantes.js';

// VIGIE-32 : compteurs globaux, indépendants du rôle (les trois rôles de pilotage voient tout).
// En attente du demandeur : SLA suspendu, donc pas de ticket « en retard ».
export function construireCompteursPilotage(groupes, enRetard) {
  const parStatut = Object.fromEntries(STATUTS.map((statut) => [statut, 0]));
  for (const groupe of groupes) {
    if (Object.hasOwn(parStatut, groupe._id)) parStatut[groupe._id] = groupe.total;
  }
  const total = Object.values(parStatut).reduce((somme, nombre) => somme + nombre, 0);
  return {
    total,
    parStatut,
    ouverts: total - parStatut.TERMINE - parStatut.ABANDONNE,
    enRetard,
  };
}

export async function compteursPilotage(maintenant = new Date()) {
  const [groupes, enRetard] = await Promise.all([
    Ticket.aggregate([{ $group: { _id: '$statut', total: { $sum: 1 } } }]),
    Ticket.countDocuments({
      statut: { $nin: ['TERMINE', 'ABANDONNE', 'EN_ATTENTE_DEMANDEUR'] },
      echeanceSla: { $lte: maintenant },
    }),
  ]);
  return {
    ...construireCompteursPilotage(groupes, enRetard),
    misAJourLe: maintenant.toISOString(),
  };
}
