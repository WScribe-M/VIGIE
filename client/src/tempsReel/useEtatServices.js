import { useCallback, useEffect, useRef, useState } from 'react';
import { appelerApi } from '../api.js';
import { socket } from './socket.js';

// État des services (VIGIE-42) : GET /api/services/etat, relu à chaque « service:etat » (émis à tous
// les connectés quand un service change d'état) et après une coupure. L'événement ne contient que
// l'identifiant et le nouvel état : l'API reste la source de vérité et applique les droits.
// Utilisé par l'écran « État des services », la carte de « Mes demandes » et le formulaire de création.

// Durée de la surbrillance d'une ligne qui vient de changer (--duration-highlight)
const DUREE_SURBRILLANCE = 1500;

/**
 * @param evenementsTickets  relire aussi à la création ou à la modification d'un ticket
 *                           (colonne « Incidents en cours » de l'écran 10)
 * @returns lignes (null pendant le chargement), erreur, recharger(), changes (ids surlignés)
 */
export function useEtatServices({ evenementsTickets = false } = {}) {
  const [lignes, setLignes] = useState(null);
  const [erreur, setErreur] = useState(false);
  const [changes, setChanges] = useState(() => new Set());
  // Une réponse arrivée après une requête plus récente est ignorée
  const derniere = useRef(0);

  const charger = useCallback(() => {
    const numero = ++derniere.current;
    appelerApi('/services/etat')
      .then((liste) => {
        if (numero !== derniere.current) return;
        setLignes(liste);
        setErreur(false);
      })
      .catch(() => {
        if (numero === derniere.current) setErreur(true);
      });
  }, []);

  useEffect(() => {
    charger();
    const surEtat = ({ _id }) => {
      charger();
      setChanges((actuels) => new Set([...actuels, _id]));
      setTimeout(() => {
        setChanges((actuels) => new Set([...actuels].filter((id) => id !== _id)));
      }, DUREE_SURBRILLANCE);
    };
    const evenements = evenementsTickets ? ['ticket:cree', 'ticket:modifie'] : [];
    socket.on('service:etat', surEtat);
    socket.on('connect', charger);
    for (const evenement of evenements) socket.on(evenement, charger);
    return () => {
      socket.off('service:etat', surEtat);
      socket.off('connect', charger);
      for (const evenement of evenements) socket.off(evenement, charger);
    };
  }, [charger, evenementsTickets]);

  const recharger = useCallback(() => {
    setErreur(false);
    setLignes(null);
    charger();
  }, [charger]);

  return { lignes, erreur, recharger, actualiser: charger, changes };
}
