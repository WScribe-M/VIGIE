import { ChartColumn } from 'lucide-react';
import { LIBELLES_DOMAINE } from '../styles/libelles.js';
import { formaterDureeMoyenne } from '../utils/dates.js';
import { EmptyState, ErrorState, Skeleton } from './Etats.jsx';
import styles from './DelaisParDomaine.module.css';

// Les deux délais, chacun sa colonne, sa couleur (--color-chart-*) et son échelle : une résolution
// se compte en heures, une prise en charge en minutes ; sur une échelle commune, les barres de prise
// en charge seraient invisibles.
const SERIES = [
  { cle: 'priseEnCharge', libelle: 'Prise en charge', classe: 'priseEnCharge' },
  { cle: 'resolution', libelle: 'Résolution', classe: 'resolution' },
];

const pluriel = (nombre, mot) => `${nombre} ${mot}${nombre > 1 ? 's' : ''}`;

/**
 * Graphique « Délais moyens par domaine » du Pilotage (VIGIE-24, docs/ecrans/composants.md, Charts) :
 * barres horizontales, une ligne par domaine, une colonne par délai.
 *
 * Le composant n'appelle pas l'API : la page (VIGIE-32) charge GET /api/pilotage/delais et lui
 * passe le résultat. Temps réel : la page recharge sur les événements de la room `pilotage`
 * (`ticket:cree`, `ticket:modifie`) ; les barres glissent alors vers leur nouvelle longueur.
 *
 * @param domaines    `domaines` de la réponse de l'API : [{ domaine, priseEnCharge, resolution }],
 *                    chaque délai valant { moyenneMinutes (ouvrées, null sans ticket), nbTickets }
 * @param minutesParJour `minutesParJour` de la réponse : longueur d'une journée ouvrée (« 1 j »)
 * @param chargement  squelettes tant que la première réponse n'est pas arrivée
 * @param erreur      calcul en échec : « Indicateurs indisponibles » (fiche 09)
 * @param onReessayer action « Réessayer » de l'erreur
 * @param texteVide   texte sous « Aucun ticket sur cette période » (fiche 09 : la période affichée)
 * @param actionVide  action de l'état vide (fiche 09 : « Voir ce mois »), facultative
 */
export function DelaisParDomaine({
  domaines = [],
  minutesParJour,
  chargement = false,
  erreur = false,
  onReessayer,
  texteVide,
  actionVide,
}) {
  if (erreur) {
    return (
      <ErrorState
        titre="Indicateurs indisponibles"
        texte="Le calcul a échoué. Les tickets ne sont pas affectés."
        onReessayer={onReessayer}
      />
    );
  }

  if (chargement) {
    return (
      <section className={styles.carte} aria-busy="true" aria-label="Délais moyens par domaine">
        <Skeleton largeur="45%" hauteur={18} />
        <div className={styles.squelettes}>
          {Object.keys(LIBELLES_DOMAINE).map((domaine) => (
            <div key={domaine} className={styles.ligneSquelette}>
              <Skeleton largeur="70%" hauteur={10} />
              <Skeleton hauteur={10} />
              <Skeleton hauteur={10} />
            </div>
          ))}
        </div>
      </section>
    );
  }

  const total = (cle) => domaines.reduce((somme, ligne) => somme + ligne[cle].nbTickets, 0);
  const totaux = { priseEnCharge: total('priseEnCharge'), resolution: total('resolution') };

  if (totaux.priseEnCharge === 0 && totaux.resolution === 0) {
    return (
      <EmptyState
        icone={ChartColumn}
        titre="Aucun ticket sur cette période"
        texte={texteVide}
        action={actionVide}
      />
    );
  }

  // Longueur maximale de chaque colonne : la plus grande moyenne du délai
  const maximum = Object.fromEntries(
    SERIES.map(({ cle }) => [
      cle,
      Math.max(1, ...domaines.map((ligne) => ligne[cle].moyenneMinutes ?? 0)),
    ]),
  );

  return (
    <section className={styles.carte} aria-labelledby="delais-par-domaine">
      <h2 id="delais-par-domaine" className="text-heading-md">
        Délais moyens par domaine
      </h2>

      <table className={styles.tableau}>
        <thead>
          <tr>
            <th scope="col" className="visuellement-cache">
              Domaine
            </th>
            {SERIES.map(({ cle, libelle, classe }) => (
              <th key={cle} scope="col" className={styles.serie}>
                <span className={`${styles.pastille} ${styles[classe]}`} aria-hidden="true" />
                {libelle}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {domaines.map((ligne) => (
            <tr key={ligne.domaine}>
              <th scope="row" className={styles.domaine}>
                {LIBELLES_DOMAINE[ligne.domaine] ?? ligne.domaine}
              </th>
              {SERIES.map(({ cle, classe }) => {
                const { moyenneMinutes, nbTickets } = ligne[cle];
                const sansDonnee = moyenneMinutes === null;
                const largeur = sansDonnee ? 0 : (moyenneMinutes / maximum[cle]) * 100;
                return (
                  <td key={cle}>
                    <span className={styles.mesure}>
                      <span className={styles.piste} aria-hidden="true">
                        <span
                          className={`${styles.barre} ${styles[classe]}`}
                          style={{ width: `${largeur}%` }}
                        />
                      </span>
                      <span className={`${styles.valeur} chiffres`}>
                        {sansDonnee ? '—' : formaterDureeMoyenne(moyenneMinutes, minutesParJour)}
                      </span>
                      <span className="visuellement-cache">
                        {sansDonnee ? 'aucun ticket' : `sur ${pluriel(nbTickets, 'ticket')}`}
                      </span>
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <p className={`${styles.pied} chiffres`}>
        Moyennes en heures ouvrées sur {pluriel(totaux.priseEnCharge, 'ticket')} pris en charge et{' '}
        {pluriel(totaux.resolution, 'ticket')} {totaux.resolution > 1 ? 'terminés' : 'terminé'}{' '}
        (abandons non comptés).
      </p>
    </section>
  );
}
