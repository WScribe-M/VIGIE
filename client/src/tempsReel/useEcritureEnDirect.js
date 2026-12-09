import { useCallback, useEffect, useRef, useState } from 'react';
import { socket } from './socket.js';

// « … est en train d'écrire… » (VIGIE-13). Événements éphémères : rien n'est enregistré en base.
// - Envoi : ecriture:debut à la frappe (répété toutes les RELANCE ms tant qu'on écrit),
//   ecriture:fin après INACTIVITE ms sans frappe, à l'envoi du message ou en quittant le ticket.
// - Réception : chaque personne disparaît à ecriture:fin, ou d'elle-même après EXPIRATION ms sans
//   nouvel ecriture:debut (onglet fermé, connexion coupée : sa « fin » n'arrivera jamais).

const INACTIVITE = 3000;
const RELANCE = 2000;
// Plus long que RELANCE : une personne qui écrit sans s'arrêter ne clignote pas
const EXPIRATION = 5000;

/**
 * @param ticketId      ticket affiché
 * @param utilisateurId utilisateur connecté (ses autres onglets ne s'affichent pas)
 * @returns ecrivent : personnes en train d'écrire ({ _id, prenom, nom }) ;
 *          signalerSaisie({ texte, interne }) : à appeler à chaque frappe ;
 *          arreterSaisie() : à appeler après l'envoi du message
 */
export function useEcritureEnDirect(ticketId, utilisateurId) {
  const [ecrivent, setEcrivent] = useState([]);
  // Saisie en cours : { interne, derniereEmission } ou null
  const saisie = useRef(null);
  const minuterieInactivite = useRef(null);
  const minuteriesReception = useRef(new Map());

  const arreterSaisie = useCallback(() => {
    clearTimeout(minuterieInactivite.current);
    if (saisie.current) {
      socket.emit('ecriture:fin', { ticketId, interne: saisie.current.interne });
      saisie.current = null;
    }
  }, [ticketId]);

  const signalerSaisie = useCallback(
    ({ texte, interne }) => {
      // Champ vidé : on n'écrit plus
      if (!texte.trim()) {
        arreterSaisie();
        return;
      }
      // Case « Note interne » changée en cours de frappe : on termine l'ancienne saisie, pour ne
      // jamais laisser un client croire qu'on lui écrit alors qu'on rédige une note interne
      if (saisie.current && saisie.current.interne !== interne) arreterSaisie();
      const maintenant = Date.now();
      if (!saisie.current || maintenant - saisie.current.derniereEmission > RELANCE) {
        socket.emit('ecriture:debut', { ticketId, interne });
        saisie.current = { interne, derniereEmission: maintenant };
      }
      clearTimeout(minuterieInactivite.current);
      minuterieInactivite.current = setTimeout(arreterSaisie, INACTIVITE);
    },
    [ticketId, arreterSaisie],
  );

  // En quittant le ticket (autre page, autre ticket) : on prévient les autres
  useEffect(() => arreterSaisie, [arreterSaisie]);

  useEffect(() => {
    const minuteries = minuteriesReception.current;
    const retirer = (id) => {
      clearTimeout(minuteries.get(id));
      minuteries.delete(id);
      setEcrivent((liste) => liste.filter((personne) => personne._id !== id));
    };
    const surDebut = ({ ticketId: idTicket, auteur }) => {
      if (idTicket !== ticketId || auteur._id === utilisateurId) return;
      clearTimeout(minuteries.get(auteur._id));
      minuteries.set(
        auteur._id,
        setTimeout(() => retirer(auteur._id), EXPIRATION),
      );
      setEcrivent((liste) =>
        liste.some((personne) => personne._id === auteur._id) ? liste : [...liste, auteur],
      );
    };
    const surFin = ({ ticketId: idTicket, auteur }) => {
      if (idTicket === ticketId) retirer(auteur._id);
    };
    socket.on('ecriture:debut', surDebut);
    socket.on('ecriture:fin', surFin);
    return () => {
      socket.off('ecriture:debut', surDebut);
      socket.off('ecriture:fin', surFin);
      for (const minuterie of minuteries.values()) clearTimeout(minuterie);
      minuteries.clear();
      setEcrivent([]);
    };
  }, [ticketId, utilisateurId]);

  return { ecrivent, signalerSaisie, arreterSaisie };
}
