import { useCallback, useEffect, useRef, useState } from 'react';
import { appelerApi } from '../api.js';
import { socket } from './socket.js';

// Pannes en cours, pour les relier aux tickets (VIGIE-42, décision du 10/12) : encart sur la fiche
// ticket du support et étiquette sur les lignes de « À traiter » et « Tous les tickets ». Sans
// cela, un gestionnaire qui ouvre un ticket de la rafale ne voit pas qu'il fait partie d'une panne.
// Deux sources, relues à chaque événement utile (l'API reste la source de vérité) :
// - GET /services/pannes : rafales pas encore confirmées (GESTIONNAIRE et ADMIN seulement) ;
// - GET /services/etat : services déclarés perturbés, avec le début de leurs tickets.

const STATUTS_CLOS = ['TERMINE', 'ABANDONNE'];
const ROLES_PANNES = ['GESTIONNAIRE', 'ADMIN'];
const EVENEMENTS = ['ticket:cree', 'ticket:modifie', 'service:etat', 'panne:detectee', 'connect'];

const idDe = (valeur) => String(valeur?._id ?? valeur ?? '');

/**
 * Incident d'un ticket, ou null. Pure : le ticket fait partie de la panne s'il est encore ouvert,
 * sur ce service et créé depuis le début de la rafale (ou de la perturbation moins une fenêtre) :
 * un vieux ticket isolé du même service n'en fait pas partie.
 * @returns { type: 'PERTURBE', service, depuis, message } ou { type: 'PANNE', service, tickets,
 *          fenetreMinutes, debut }
 */
export function incidentDuTicket(ticket, pannes, etats) {
  if (!ticket?.service || STATUTS_CLOS.includes(ticket.statut)) return null;
  const serviceId = idDe(ticket.service);
  const cree = new Date(ticket.createdAt);
  // Une panne confirmée l'emporte : la rafale n'est plus signalée une fois le service perturbé
  const perturbe = etats.find(
    (ligne) =>
      ligne._id === serviceId &&
      ligne.etat === 'PERTURBE' &&
      ligne.debutIncidents &&
      cree >= new Date(ligne.debutIncidents),
  );
  if (perturbe) {
    return {
      type: 'PERTURBE',
      service: perturbe.nom,
      depuis: perturbe.depuis,
      message: perturbe.message,
    };
  }
  const panne = pannes.find(
    (alerte) => alerte.service._id === serviceId && cree >= new Date(alerte.debut),
  );
  if (panne) {
    return {
      type: 'PANNE',
      service: panne.service.nom,
      tickets: panne.tickets,
      fenetreMinutes: panne.fenetreMinutes,
      debut: panne.debut,
    };
  }
  return null;
}

/** @returns incidentDe(ticket) : l'incident du ticket, ou null (rien tant que rien n'est chargé) */
export function useIncidentsServices(role) {
  const [pannes, setPannes] = useState([]);
  const [etats, setEtats] = useState([]);
  const derniere = useRef(0);
  const lirePannes = ROLES_PANNES.includes(role);

  // En cas d'erreur, on garde ce qui est affiché : la page a son propre état d'erreur
  const charger = useCallback(() => {
    const numero = ++derniere.current;
    Promise.all([
      lirePannes ? appelerApi('/services/pannes') : Promise.resolve([]),
      appelerApi('/services/etat'),
    ])
      .then(([listePannes, listeEtats]) => {
        if (numero !== derniere.current) return;
        setPannes(listePannes);
        setEtats(listeEtats);
      })
      .catch(() => {});
  }, [lirePannes]);

  useEffect(() => {
    charger();
    for (const evenement of EVENEMENTS) socket.on(evenement, charger);
    return () => {
      for (const evenement of EVENEMENTS) socket.off(evenement, charger);
    };
  }, [charger]);

  return useCallback((ticket) => incidentDuTicket(ticket, pannes, etats), [pannes, etats]);
}
