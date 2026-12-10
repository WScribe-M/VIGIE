import mongoose from 'mongoose';
import { NIVEAUX_ALERTE_SLA, STATUTS, TYPES_NOTIFICATION } from './constantes.js';

// Enregistrée en base avant d'être émise par Socket.io : rien n'est perdu hors ligne
const notificationSchema = new mongoose.Schema(
  {
    destinataire: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: TYPES_NOTIFICATION, required: true },
    ticket: { type: mongoose.Schema.Types.ObjectId, ref: 'Ticket' },
    // Alerte SLA seulement : ORANGE (échéance proche) ou ROUGE (en retard), jamais AUCUNE
    niveau: { type: String, enum: NIVEAUX_ALERTE_SLA.filter((niveau) => niveau !== 'AUCUNE') },
    // Changement de statut seulement (VIGIE-22) : le statut pris à ce moment-là. Le ticket a pu
    // changer encore depuis, la notification doit dire ce qui s'est passé à sa date.
    statut: { type: String, enum: STATUTS },
    // État des services seulement (VIGIE-42) : le service et le message public de ce moment-là,
    // pour la même raison (le message est remplacé au changement d'état suivant)
    service: { type: mongoose.Schema.Types.ObjectId, ref: 'Service' },
    message: { type: String },
    lu: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: 'date', updatedAt: false } },
);

notificationSchema.index({ destinataire: 1, lu: 1, date: -1 });
// Les notifications lues sont supprimées par MongoDB après 90 jours ; les non lues sont gardées
notificationSchema.index(
  { date: 1 },
  { expireAfterSeconds: 90 * 24 * 60 * 60, partialFilterExpression: { lu: true } },
);

export const Notification = mongoose.model('Notification', notificationSchema);
