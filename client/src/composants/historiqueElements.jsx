import {
  CircleDot,
  Flag,
  GitMerge,
  PenLine,
  Plus,
  RotateCcw,
  SquareArrowOutUpRight,
  User,
  Users,
} from 'lucide-react';
import { ICONES_STATUT } from '../styles/icones.js';
import { LIBELLES_DOMAINE } from '../styles/libelles.js';
import { PriorityBadge } from './PriorityBadge.jsx';
import { StatusBadge } from './StatusBadge.jsx';
import { Changement } from './TimelineItem.jsx';

// Historique d'un ticket (VIGIE-9) : traduit chaque entrée renvoyée par l'API (champ, ancienne et
// nouvelle valeur, auteur, date, motif) en un élément de frise, avec les textes de la fiche 06.
// Fichier à part de HistoriqueTicket.jsx (VIGIE-52) : l'onglet « Historique » en affiche le
// nombre, et un fichier de composant ne doit exporter que des composants (rechargement à chaud).

// Motif technique posé par le serveur (ticketService, ATTRIBUTION_AUTOMATIQUE) : ce n'est pas un
// texte à afficher, il marque l'attribution faite à la création du ticket
const ATTRIBUTION_AUTOMATIQUE = 'ATTRIBUTION_AUTOMATIQUE';

const nomComplet = (personne) => (personne ? `${personne.prenom} ${personne.nom}` : '');
const memeId = (a, b) => Boolean(a && b) && String(a._id ?? a) === String(b._id ?? b);

// Une prise en charge ou une attribution d'un ticket NOUVEAU écrit deux entrées au même instant,
// par le même auteur : statut NOUVEAU → EN_COURS, puis technicien. On n'en affiche qu'une.
function compagnon(entree, historique, champ) {
  return historique.find(
    (autre) =>
      autre !== entree &&
      autre.champ === champ &&
      autre.date === entree.date &&
      memeId(autre.auteur, entree.auteur) &&
      (champ === 'technicien' ||
        (autre.ancienneValeur === 'NOUVEAU' && autre.nouvelleValeur === 'EN_COURS')),
  );
}

// Le technicien choisi est-il l'auteur lui-même ? Oui : il s'est assigné (« a pris en charge »).
// Non : quelqu'un d'autre le lui a attribué (VIGIE-29, responsable DSI)
const sAssigne = (entree) => memeId(entree.nouvelleValeur, entree.auteur);

// Entrée doublée, à ne pas afficher : le technicien d'une prise en charge (la ligne de statut dit
// « a pris en charge »), ou le statut d'une attribution (la ligne du technicien dit « a attribué »)
function estDoublon(entree, historique) {
  if (entree.champ === 'technicien') {
    return sAssigne(entree) && Boolean(compagnon(entree, historique, 'statut'));
  }
  if (entree.champ === 'statut' && entree.ancienneValeur === 'NOUVEAU') {
    const technicien = compagnon(entree, historique, 'technicien');
    return Boolean(technicien) && !sAssigne(technicien);
  }
  return false;
}

function statuts(entree) {
  return (
    <Changement
      avant={<StatusBadge statut={entree.ancienneValeur} />}
      apres={<StatusBadge statut={entree.nouvelleValeur} />}
    />
  );
}

// Icône, phrase et changement affichés pour une entrée
function decrire(entree, demandeur, historique) {
  const { champ, ancienneValeur: avant, nouvelleValeur: apres } = entree;
  if (champ === 'statut') {
    if (!avant) return { icone: Plus, action: 'a signalé l’incident' };
    if (avant === 'NOUVEAU' && apres === 'EN_COURS') {
      return { icone: User, action: 'a pris en charge le ticket', changement: statuts(entree) };
    }
    if (avant === 'TERMINE' && apres === 'EN_COURS') {
      // Contestation par le demandeur, ou réouverture par le support (cadrage 3.1)
      const action = memeId(entree.auteur, demandeur) ? 'a contesté' : 'a rouvert le ticket';
      return { icone: RotateCcw, action, changement: statuts(entree) };
    }
    return {
      icone: ICONES_STATUT[apres] ?? CircleDot,
      action: 'a changé le statut',
      changement: statuts(entree),
    };
  }
  if (champ === 'priorite') {
    return {
      icone: Flag,
      action: 'a requalifié la priorité',
      changement: (
        <Changement
          avant={<PriorityBadge priorite={avant} />}
          apres={<PriorityBadge priorite={apres} />}
        />
      ),
    };
  }
  if (champ === 'doublon') {
    // Sur le ticket principal (VIGIE-16) : nouvelleValeur est la référence du doublon (VIG-0026)
    return { icone: GitMerge, action: `a rattaché ${apres} comme doublon` };
  }
  if (champ === 'jira') {
    // Issue créée pour l'équipe de développement (VIGIE-54) : nouvelleValeur est sa clé (PROJ-123)
    // AUTOMATIQUE : créée à l'ouverture du ticket (décision du 10/12/2026) ; l'auteur affiché est
    // celui qui a ouvert le ticket
    if (avant === 'AUTOMATIQUE') {
      return {
        icone: SquareArrowOutUpRight,
        action: `a ouvert l’issue Jira ${apres} (automatique)`,
      };
    }
    return { icone: SquareArrowOutUpRight, action: `a créé l’issue Jira ${apres}` };
  }
  if (champ === 'domaine') {
    return {
      icone: PenLine,
      action: 'a changé le domaine',
      changement: <Changement avant={LIBELLES_DOMAINE[avant]} apres={LIBELLES_DOMAINE[apres]} />,
    };
  }
  if (champ === 'technicien') {
    // Technicien responsable du service, attribué à la création (décision du 10/12/2026)
    if (entree.motif === ATTRIBUTION_AUTOMATIQUE) {
      return {
        icone: User,
        action: `Attribué automatiquement à ${nomComplet(apres)} (responsable du service)`,
      };
    }
    if (!avant && apres) {
      // Attribution d'un ticket qui n'avait pas de technicien (s'il était NOUVEAU, il passe En cours)
      const statut = compagnon(entree, historique, 'statut');
      return {
        icone: User,
        action: sAssigne(entree)
          ? 'a pris en charge le ticket'
          : `a attribué le ticket à ${nomComplet(apres)}`,
        changement: statut && statuts(statut),
      };
    }
    // « Non assigné » : texte du design system pour une personne absente
    return {
      icone: User,
      action: 'a réattribué le ticket',
      changement: (
        <Changement
          avant={nomComplet(avant) || 'Non assigné'}
          apres={nomComplet(apres) || 'Non assigné'}
        />
      ),
    };
  }
  return null;
}

/**
 * Éléments affichés par la frise, sans les entrées doublées et avec une seule ligne pour les
 * personnes concernées. Exportée pour le compteur de l'onglet « Historique » (VIGIE-52).
 * @param historique entrées de GET /api/tickets/:id
 * @param demandeur  demandeur du ticket : distingue une contestation d'une réouverture
 */
export function elementsHistorique(historique = [], demandeur) {
  const elements = historique
    .filter((entree) => !estDoublon(entree, historique))
    .map((entree) => ({
      // Attribution automatique : ni auteur (le demandeur n'a rien choisi) ni motif affichés
      entree:
        entree.motif === ATTRIBUTION_AUTOMATIQUE
          ? { ...entree, auteur: null, motif: null }
          : entree,
      description: decrire(entree, demandeur, historique),
    }))
    .filter(({ description }) => description);

  // Personnes déclarées concernées (VIGIE-15) : une seule ligne, « 3 personnes se sont déclarées
  // concernées » (fiche 06), placée au dernier rattachement. Pas de noms : un client ne les reçoit
  // pas pour les autres personnes (masquerConcernes côté serveur).
  const concernes = historique.filter((entree) => entree.champ === 'concerne');
  if (concernes.length) {
    const derniere = concernes.at(-1);
    const position = elements.findIndex(
      ({ entree }) => new Date(entree.date) > new Date(derniere.date),
    );
    const une = concernes.length === 1;
    elements.splice(position === -1 ? elements.length : position, 0, {
      entree: { ...derniere, auteur: null, motif: null },
      description: {
        icone: Users,
        action: une
          ? '1 personne s’est déclarée concernée'
          : `${concernes.length} personnes se sont déclarées concernées`,
      },
    });
  }

  return elements;
}
