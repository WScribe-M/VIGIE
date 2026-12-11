import { ChartColumn, Clock3, Gauge, LayoutDashboard, Ticket, UsersRound } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { appelerApi } from '../api.js';
import { DelaisParDomaine } from '../composants/DelaisParDomaine.jsx';
import { EmptyState, ErrorState, Skeleton } from '../composants/Etats.jsx';
import { IndicateursQualite } from '../composants/IndicateursQualite.jsx';
import { RequalificationsDemandeurs } from '../composants/RequalificationsDemandeurs.jsx';
import { EvolutionHebdomadaire, VolumetrieCharge } from '../composants/VolumetrieCharge.jsx';
import { StatusBadge } from '../composants/StatusBadge.jsx';
import { Tabs } from '../composants/Tabs.jsx';
import { PageHeader } from '../composants/PageHeader.jsx';
import { TRAIT_ICONE } from '../styles/icones.js';
import { LIBELLES_STATUT } from '../styles/libelles.js';
import { socket } from '../tempsReel/socket.js';
import styles from './Pilotage.module.css';

const STATUTS = Object.entries(LIBELLES_STATUT);

// La page est découpée en trois onglets, un par question (décision du 11/12, test de bout en bout) :
// où en est-on, qui traite quoi, le support est-il de bonne qualité. Une seule requête charge tout.
const ONGLETS = [
  { valeur: 'ensemble', libelle: 'Vue d’ensemble', icone: LayoutDashboard },
  { valeur: 'charge', libelle: 'Charge et délais', icone: UsersRound },
  { valeur: 'qualite', libelle: 'Qualité', icone: Gauge },
];

export function Pilotage() {
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState(false);
  const derniereRequete = useRef(0);
  const [onglet, setOnglet] = useState('ensemble');

  const actualiser = useCallback(() => {
    const numero = ++derniereRequete.current;
    Promise.all([
      appelerApi('/pilotage/compteurs'),
      appelerApi('/pilotage/delais'),
      appelerApi('/pilotage/qualite'),
      appelerApi('/pilotage/volumetrie'),
      appelerApi('/pilotage/requalifications'),
    ])
      .then(([compteurs, delais, qualite, volumetrie, requalifications]) => {
        if (numero !== derniereRequete.current) return;
        setDonnees({ compteurs, delais, qualite, volumetrie, requalifications });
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
    // « Je suis aussi concerné » : un doublon de plus est évité (VIGIE-34)
    socket.on('suiveur:ajoute', actualiser);
    // Un gestionnaire activé ou désactivé change la liste de la charge (VIGIE-33)
    socket.on('utilisateur:modifie', actualiser);
    socket.on('connect', actualiser);
    // Une échéance peut passer sans modification du ticket : recalcul toutes les minutes.
    const minuteur = setInterval(actualiser, 60_000);
    const refRequete = derniereRequete;
    return () => {
      clearInterval(minuteur);
      ++refRequete.current;
      socket.off('ticket:cree', actualiser);
      socket.off('ticket:modifie', actualiser);
      socket.off('suiveur:ajoute', actualiser);
      socket.off('utilisateur:modifie', actualiser);
      socket.off('connect', actualiser);
    };
  }, [actualiser]);

  const compteurs = donnees?.compteurs;
  const cartes = compteurs && [
    { titre: 'Tickets ouverts', nombre: compteurs.ouverts, icone: Ticket },
    {
      titre: 'En retard',
      nombre: compteurs.enRetard,
      icone: Clock3,
      alerte: true,
      // Taux de tickets en retard (VIGIE-34), sur les tickets ouverts
      taux: donnees.qualite.retard.taux,
    },
  ];

  return (
    <>
      <PageHeader />
      <section className={styles.page} aria-label="Pilotage des incidents">
        <div className={styles.entete}>
          <h1 className="text-display-lg">Pilotage</h1>
          <p>Mis à jour en direct</p>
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
            {[1, 2].map((n) => (
              <div className={styles.kpi} key={n}>
                <Skeleton largeur="60%" hauteur={10} />
                <Skeleton largeur="45%" hauteur={28} />
              </div>
            ))}
            {/* Cartes de graphiques vides de 160 px (fiche 09, état Chargement) */}
            {[1, 2].map((n) => (
              <div className={styles.carteVide} key={`graphique-${n}`}>
                <Skeleton largeur="100%" hauteur={160} />
              </div>
            ))}
          </div>
        ) : compteurs.total === 0 ? (
          <EmptyState icone={ChartColumn} titre="Aucun ticket sur cette période" />
        ) : (
          <Tabs
            libelle="Parties du pilotage"
            classe={styles.onglets}
            onglets={ONGLETS}
            valeur={onglet}
            onChange={setOnglet}
          >
            <div className={styles.panneau}>
              {onglet === 'ensemble' && (
                <>
                  <div className={styles.kpis}>
                    {cartes.map(({ titre, nombre, icone: Icone, alerte, taux }) => (
                      <div className={`${styles.kpi} ${alerte ? styles.alerte : ''}`} key={titre}>
                        <div className={styles.kpiTitre}>
                          <span>{titre}</span>
                          <Icone size={18} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
                        </div>
                        <div className={styles.valeurs}>
                          <strong className="text-numeric-xl chiffres">{nombre}</strong>
                          {taux !== undefined && (
                            <span className={`${styles.taux} chiffres`}>
                              {taux === null ? '—' : `${taux}\u00a0%`}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  {/* Fiche 09 : « Tickets ouverts par statut » (4fr) à côté de « Évolution hebdomadaire » (8fr) */}
                  <div className={styles.grilleStatuts}>
                    <section className={styles.detail} aria-labelledby="statuts-titre">
                      <h2 id="statuts-titre" className="text-heading-lg">
                        Tickets ouverts par statut
                      </h2>
                      <ul className={styles.statuts}>
                        {STATUTS.map(([cle]) => (
                          <li className={styles.statut} key={cle}>
                            <StatusBadge statut={cle} />
                            <strong className="chiffres">{compteurs.parStatut[cle] ?? 0}</strong>
                          </li>
                        ))}
                      </ul>
                      <p className={styles.total}>
                        Total des tickets : <strong className="chiffres">{compteurs.total}</strong>
                      </p>
                    </section>
                    <EvolutionHebdomadaire semaines={donnees.volumetrie.semaines} />
                  </div>
                </>
              )}
              {onglet === 'charge' && (
                <>
                  <VolumetrieCharge volumetrie={donnees.volumetrie} />
                  <DelaisParDomaine {...donnees.delais} />
                </>
              )}
              {onglet === 'qualite' && (
                <>
                  <IndicateursQualite qualite={donnees.qualite} />
                  <RequalificationsDemandeurs demandeurs={donnees.requalifications.demandeurs} />
                </>
              )}
            </div>
          </Tabs>
        )}
      </section>
    </>
  );
}
