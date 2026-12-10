// Icônes Lucide associées aux valeurs métier (handoff de design).
// Toujours avec TRAIT_ICONE, jamais dans un cercle coloré, jamais seules pour porter un état.
// Les icônes de navigation sont dans PAGES (client/src/auth/roles.js), avec chaque page.
import {
  Building2,
  CircleAlert,
  CircleCheck,
  CircleDot,
  CirclePause,
  CircleQuestionMark,
  CircleSlash,
  Clock,
  Coffee,
  Database,
  Gauge,
  Globe,
  LoaderCircle,
  Mail,
  MapPin,
  MessageCircleQuestionMark,
  Monitor,
  OctagonX,
  Phone,
  Printer,
  User,
  Users,
} from 'lucide-react';
import { createElement } from 'react';

export const TRAIT_ICONE = 1.75;

// Tailles du handoff : 16 px dans les tableaux, 20 px dans la navigation.
// Les badges suivent leur hauteur (voir StatusBadge, SlaBadge).
export const TAILLE_ICONE = { tableau: 16, navigation: 20 };

export const ICONES_STATUT = {
  NOUVEAU: CircleDot,
  EN_COURS: LoaderCircle,
  EN_ATTENTE_DEMANDEUR: MessageCircleQuestionMark, // « message-circle-question » dans le handoff
  TERMINE: CircleCheck,
  ABANDONNE: CircleSlash,
};

export const ICONES_SLA = {
  DANS_LES_TEMPS: Clock,
  ECHEANCE_PROCHE: Clock,
  EN_RETARD: Clock,
  SUSPENDU: CirclePause,
};

export const ICONES_IMPACT = { FAIBLE: User, MOYEN: Users, FORT: Building2 };

export const ICONES_URGENCE = { FAIBLE: Coffee, MOYENNE: Gauge, HAUTE: OctagonX };

// État d'un service (fiche 02) : toujours avec son libellé, jamais la couleur seule
export const ICONES_ETAT_SERVICE = { OPERATIONNEL: CircleCheck, PERTURBE: CircleAlert };

export const ICONES_CANAL = { TELEPHONE: Phone, EMAIL: Mail, DIRECT: MapPin };

// Services du catalogue : « Autre / je ne sais pas » pour tout service inconnu
const ICONES_SERVICE = {
  VPN: Globe,
  Messagerie: Mail,
  ERP: Database,
  Imprimante: Printer,
  'Poste de travail': Monitor,
  'Autre / je ne sais pas': CircleQuestionMark, // « circle-help » dans le handoff
};

export function iconeService(nomService) {
  return ICONES_SERVICE[nomService] ?? CircleQuestionMark;
}

// Icône d'un service en JSX : <IconeService nom={ticket.service.nom} size={16} />.
// Le composant Lucide est choisi ici plutôt que dans l'écran : React interdit de « créer » un
// composant pendant le rendu (const Icone = iconeService(nom), puis <Icone />).
export function IconeService({ nom, ...props }) {
  return createElement(iconeService(nom), {
    strokeWidth: TRAIT_ICONE,
    'aria-hidden': true,
    ...props,
  });
}
