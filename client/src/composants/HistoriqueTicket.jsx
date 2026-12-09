import { History } from 'lucide-react';
import { formaterDateHeure } from '../utils/dates.js';
import { EmptyState } from './Etats.jsx';
import { elementsHistorique } from './historiqueElements.jsx';
import { Timeline, TimelineItem } from './TimelineItem.jsx';

const nomComplet = (personne) => (personne ? `${personne.prenom} ${personne.nom}` : '');

// Frise de l'historique d'un ticket (VIGIE-9) ; les éléments sont calculés dans historiqueElements.jsx

/**
 * Historique d'un ticket, par ordre chronologique (l'API le renvoie déjà trié).
 * @param historique entrées de GET /api/tickets/:id
 * @param demandeur  demandeur du ticket : distingue une contestation d'une réouverture
 */
export function HistoriqueTicket({ historique = [], demandeur }) {
  const elements = elementsHistorique(historique, demandeur);
  if (!elements.length) {
    return <EmptyState icone={History} titre="Aucun changement enregistré pour l’instant" />;
  }
  return (
    <Timeline libelle="Historique du ticket">
      {elements.map(({ entree, description }) => (
        <TimelineItem
          key={entree._id ?? `${entree.champ}-${entree.date}`}
          {...description}
          auteur={nomComplet(entree.auteur)}
          motif={entree.motif}
          date={entree.date}
          dateAffichee={formaterDateHeure(entree.date)}
        />
      ))}
    </Timeline>
  );
}
