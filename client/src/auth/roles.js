import {
  Activity,
  ChartColumn,
  CircleQuestionMark,
  House,
  Inbox,
  Plus,
  Server,
  Ticket,
  Users,
} from 'lucide-react';

// Page d'accueil et menu selon le rôle (cadrage, section 3.2).
// C'est du confort d'affichage : les droits réels sont vérifiés par l'API.
// Chaque page porte son icône Lucide (barre latérale) : la renommer ne fait pas disparaître l'icône.
// Une page s'ajoute ici avec sa story, jamais avant d'exister (cadrage 9.11).
export const PAGES = {
  mesDemandes: { chemin: '/mes-demandes', libelle: 'Mes demandes', icone: House },
  nouveauTicket: { chemin: '/tickets/nouveau', libelle: 'Nouveau ticket', icone: Plus },
  maFile: { chemin: '/ma-file', libelle: 'À traiter', icone: Inbox },
  tousLesTickets: { chemin: '/tickets', libelle: 'Tous les tickets', icone: Ticket },
  pilotage: { chemin: '/pilotage', libelle: 'Pilotage', icone: ChartColumn },
  // État des services (VIGIE-42, fiche 10) : tous les rôles, l'action reste au support
  etatServices: { chemin: '/services', libelle: 'État des services', icone: Activity },
  // Aide (FAQ, fiche 15) : tous les rôles, contenu statique
  aide: { chemin: '/aide', libelle: 'Aide', icone: CircleQuestionMark },
  // Section « Administration » (fiche 12) : utilisateurs (VIGIE-37) et catalogue de services (VIGIE-60)
  utilisateurs: { chemin: '/administration/utilisateurs', libelle: 'Utilisateurs', icone: Users },
  servicesAdministration: {
    chemin: '/administration/services',
    libelle: 'Services',
    icone: Server,
  },
};

export const MENU_PAR_ROLE = {
  CLIENT: [PAGES.mesDemandes, PAGES.nouveauTicket, PAGES.etatServices, PAGES.aide],
  GESTIONNAIRE: [
    PAGES.maFile,
    PAGES.tousLesTickets,
    PAGES.pilotage,
    PAGES.etatServices,
    PAGES.aide,
  ],
  LECTEUR: [PAGES.pilotage, PAGES.tousLesTickets, PAGES.etatServices, PAGES.aide],
  ADMIN: [
    PAGES.tousLesTickets,
    PAGES.pilotage,
    PAGES.etatServices,
    PAGES.aide,
    { ...PAGES.utilisateurs, section: 'Administration' },
    PAGES.servicesAdministration,
  ],
};

export function accueilDuRole(role) {
  return MENU_PAR_ROLE[role]?.[0].chemin ?? '/connexion';
}
