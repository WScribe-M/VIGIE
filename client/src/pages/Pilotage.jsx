import { ChartColumn, Clock3, Layers3, Ticket } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { appelerApi } from '../api.js';
import { EmptyState, ErrorState, Skeleton } from '../composants/Etats.jsx';
import { PageHeader } from '../composants/PageHeader.jsx';
import { TRAIT_ICONE } from '../styles/icones.js';
import { LIBELLES_STATUT } from '../styles/libelles.js';
import { socket } from '../tempsReel/socket.js';
import styles from './Pilotage.module.css';

const STATUTS = Object.entries(LIBELLES_STATUT);

export function Pilotage() {
  const [compteurs, setCompteurs] = useState(null);
  const [erreur, setErreur] = useState(false);
  const derniereRequete = useRef(0);

  const actualiser = useCallback(() => {
    const numero = ++derniereRequete.current;
    appelerApi('/pilotage/compteurs')
      .then((donnees) => {
        if (numero !== derniereRequete.current) return;
        setCompteurs(donnees);
        setErreur(false);
      })
      .catch(() => {
        if (numero === derniereRequete.current) setErreur(true);
      });
  }, []);

  useEffect(() => {
    actualiser();
    // La room « pilotage » est attribuée automatiquement par le serveur selon le rôle.
    // On relit l'API après chaque événement et chaque reconnexion (source de vérité).
    socket.on('ticket:cree', actualiser);
    socket.on('ticket:modifie', actualiser);
    socket.on('connect', actualiser);
    // Une échéance peut passer sans modification du ticket : recalcul toutes les minutes.
    const minuteur = setInterval(actualiser, 60_000);
    const refRequete = derniereRequete;
    return () => {
      clearInterval(minuteur);
      ++refRequete.current;
      socket.off('ticket:cree', actualiser);
      socket.off('ticket:modifie', actualiser);
      socket.off('connect', actualiser);
    };
  }, [actualiser]);

  const cartes = compteurs && [
    { titre: 'Tickets ouverts', nombre: compteurs.ouverts, icone: Ticket },
    { titre: 'Tous les incidents', nombre: compteurs.total, icone: Layers3 },
    { titre: 'En retard', nombre: compteurs.enRetard, icone: Clock3, alerte: true },
  ];

  return (
    <>
      <PageHeader />
      <section className={styles.page} aria-label="Pilotage des incidents">
        <div className={styles.entete}>
          <h1 className="text-display-lg">Pilotage</h1>
          <p>Vue d’ensemble des incidents · mise à jour en direct</p>
        </div>

        {erreur ? (
          <ErrorState
            titre="Indicateurs indisponibles"
            texte="Le calcul a échoué. Les tickets ne sont pas affectés."
            onReessayer={() => {
              setErreur(false);
              actualiser();
            }}
          />
        ) : !compteurs ? (
          <div className={styles.kpis} aria-label="Chargement des indicateurs" aria-busy="true">
            {[1, 2, 3].map((n) => (
              <div className={styles.kpi} key={n}>
                <Skeleton largeur="60%" hauteur={12} />
                <Skeleton largeur="45%" hauteur={36} />
              </div>
            ))}
          </div>
        ) : compteurs.total === 0 ? (
          <EmptyState icone={ChartColumn} titre="Aucun ticket pour l’instant" />
        ) : (
          <>
            <div className={styles.kpis} aria-live="polite" aria-atomic="true">
              {cartes.map(({ titre, nombre, icone: Icone, alerte }) => (
                <div className={`${styles.kpi} ${alerte ? styles.alerte : ''}`} key={titre}>
                  <div className={styles.kpiTitre}>
                    <span>{titre}</span>
                    <Icone size={18} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
                  </div>
                  <strong className={styles.kpiNombre}>{nombre}</strong>
                </div>
              ))}
            </div>
            <section className={styles.detail} aria-labelledby="statuts-titre">
              <h2 id="statuts-titre" className="text-heading-lg">
                Incidents par statut
              </h2>
              <ul className={styles.statuts}>
                {STATUTS.map(([cle, libelle]) => (
                  <li className={styles.statut} key={cle}>
                    <span>{libelle}</span>
                    <strong className="chiffres">{compteurs.parStatut[cle] ?? 0}</strong>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </section>
    </>
  );
}
