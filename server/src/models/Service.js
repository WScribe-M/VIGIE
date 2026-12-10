import mongoose from 'mongoose';
import { DOMAINES, ETATS_SERVICE } from './constantes.js';

// Catalogue de services : le client choisit un service, le domaine technique en est déduit
const serviceSchema = new mongoose.Schema(
  {
    nom: { type: String, required: true, trim: true },
    domaine: { type: String, enum: DOMAINES, required: true },
    actif: { type: Boolean, default: true },
    // État des services (VIGIE-42, cadrage 9.8) : confirmé par le support, jamais automatique.
    // Les services créés avant VIGIE-42 n'ont pas ces champs en base : un service sans état est
    // opérationnel (penser au défaut dans les requêtes et avec .lean()).
    etat: { type: String, enum: ETATS_SERVICE, default: 'OPERATIONNEL' },
    // Message public obligatoire à chaque changement : lu par tous, affiché dans le formulaire
    etatMessage: { type: String, trim: true, maxlength: 500, default: null },
    // « depuis 09:40 · Mamadou Koné » (fiche 10)
    etatDepuis: { type: Date, default: null },
    etatPar: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    // Dernière alerte « Panne probable » envoyée au support : pas de nouvelle alerte pendant la
    // même fenêtre de détection (PANNE_FENETRE_MINUTES), même si les tickets continuent d'arriver
    alertePanneLe: { type: Date, default: null },
    // Technicien attribué automatiquement aux nouveaux tickets du service (décision du 10/12/2026) :
    // un GESTIONNAIRE actif, ou null (le ticket reste non assigné). Le ticket reste NOUVEAU.
    technicienResponsable: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

// Comparaison des noms à la française, sans tenir compte des majuscules (« vpn » = « VPN »).
// L’index unique, le tri du catalogue et le seed utilisent la même : une requête sans
// cette collation ne verrait pas les mêmes doublons que l’index.
export const COLLATION_NOM = { locale: 'fr', strength: 2 };

// Unicité des noms
serviceSchema.index(
  { nom: 1 },
  { name: 'nom_unique_insensible_casse', unique: true, collation: COLLATION_NOM },
);

export const Service = mongoose.model('Service', serviceSchema);
