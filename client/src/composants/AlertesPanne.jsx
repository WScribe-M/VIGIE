import { Activity, ArrowRight } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { appelerApi } from '../api.js';
import { TRAIT_ICONE } from '../styles/icones.js';
import { socket } from '../tempsReel/socket.js';
import styles from './AlertesPanne.module.css';

// Alertes « Panne probable » de « À traiter » (VIGIE-42, cadrage 9.8) : une rafale de tickets sur un
// même service, détectée par le serveur, pas encore confirmée. Seul le support les voit : les
// clients ne sont prévenus qu'une fois la perturbation signalée sur « État des services ».
// Relues par l'API (GET /services/pannes) à chaque événement utile ; « panne:detectee » (room
// support, une fois par rafale) ajoute l'étiquette « Nouveau · à l’instant » des lignes arrivées
// en direct (fiche 07), pendant une minute.

const DUREE_NOUVEAU = 60 * 1000;

export function AlertesPanne() {
  const [pannes, setPannes] = useState([]);
  const [nouvelles, setNouvelles] = useState(() => new Set());
  const derniere = useRef(0);

  // En cas d'erreur, on garde les alertes affichées : « À traiter » a son propre état d'erreur
  const charger = useCallback(() => {
    const numero = ++derniere.current;
    appelerApi('/services/pannes')
      .then((liste) => numero === derniere.current && setPannes(liste))
      .catch(() => {});
  }, []);

  useEffect(() => {
    charger();
    const surDetection = ({ service }) => {
      charger();
      setNouvelles((actuelles) => new Set([...actuelles, service._id]));
      setTimeout(() => {
        setNouvelles((actuelles) => new Set([...actuelles].filter((id) => id !== service._id)));
      }, DUREE_NOUVEAU);
    };
    // Une création, une clôture ou une confirmation change la liste des pannes probables
    const evenements = ['ticket:cree', 'ticket:modifie', 'service:etat', 'connect'];
    socket.on('panne:detectee', surDetection);
    for (const evenement of evenements) socket.on(evenement, charger);
    return () => {
      socket.off('panne:detectee', surDetection);
      for (const evenement of evenements) socket.off(evenement, charger);
    };
  }, [charger]);

  return (
    <div className={styles.alertes} aria-live="polite">
      {pannes.map((panne) => (
        <div key={panne.service._id} className={styles.alerte}>
          <Activity size={18} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
          {nouvelles.has(panne.service._id) && (
            <span className={styles.nouveau}>Nouveau · à l’instant</span>
          )}
          <p className={styles.texte}>
            <strong>Panne probable :</strong> {panne.service.nom}, {panne.tickets} tickets en{' '}
            {panne.fenetreMinutes} min
          </p>
          <Link to="/services" className={styles.lien}>
            Voir l’état des services
            <ArrowRight size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
          </Link>
        </div>
      ))}
    </div>
  );
}
