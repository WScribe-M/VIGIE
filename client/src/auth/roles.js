import { Activity, ChartColumn, House, Inbox, Plus, Ticket, Users } from 'lucide-react';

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
  // Section « Administration » (fiche 12) ; « Services » (VIGIE-4) s'ajoutera avec son écran
  utilisateurs: { chemin: '/administration/utilisateurs', libelle: 'Utilisateurs', icone: Users },
};

export const MENU_PAR_ROLE = {
  CLIENT: [PAGES.mesDemandes, PAGES.nouveauTicket, PAGES.etatServices],
  GESTIONNAIRE: [PAGES.maFile, PAGES.tousLesTickets, PAGES.pilotage, PAGES.etatServices],
  LECTEUR: [PAGES.pilotage, PAGES.tousLesTickets, PAGES.etatServices],
  ADMIN: [
    PAGES.tousLesTickets,
    PAGES.pilotage,
    PAGES.etatServices,
    { ...PAGES.utilisateurs, section: 'Administration' },
  ],
};

export function accueilDuRole(role) {
  return MENU_PAR_ROLE[role]?.[0].chemin ?? '/connexion';
}
