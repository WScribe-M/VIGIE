import { ChartColumn } from 'lucide-react';
import { LIBELLES_DOMAINE } from '../styles/libelles.js';
import { formaterDureeMoyenne } from '../utils/dates.js';
import { EmptyState, ErrorState, Skeleton } from './Etats.jsx';
import styles from './DelaisParDomaine.module.css';

// Les deux délais, chacun sa couleur (--color-chart-*), côte à côte dans chaque domaine
const SERIES = [
  { cle: 'priseEnCharge', libelle: 'Prise en charge', classe: 'priseEnCharge' },
  { cle: 'resolution', libelle: 'Résolution', classe: 'resolution' },
];

const pluriel = (nombre, mot) => `${nombre} ${mot}${nombre > 1 ? 's' : ''}`;

/**
 * Graphique « Délais moyens par domaine » du Pilotage (VIGIE-24, docs/ecrans/composants.md, Charts) :
 * barres verticales groupées, une colonne par domaine, deux barres (prise en charge, résolution) sur
 * une même échelle (modèle B choisi le 08/12).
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
            <div key={domaine} className={styles.groupeSquelette}>
              <Skeleton largeur="18px" hauteur={64} />
              <Skeleton largeur="18px" hauteur={140} />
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

  // Une seule échelle pour les deux délais (décision du 08/12, modèle B) : la plus grande moyenne.
  // On voit ainsi d'un coup d'œil combien la résolution prend de plus que la prise en charge.
  const maximum = Math.max(
    1,
    ...domaines.flatMap((ligne) => SERIES.map(({ cle }) => ligne[cle].moyenneMinutes ?? 0)),
  );
  const duree = (minutes) =>
    minutes === null ? '—' : formaterDureeMoyenne(minutes, minutesParJour);

  return (
    <section className={styles.carte} aria-labelledby="delais-par-domaine">
      <h2 id="delais-par-domaine" className="text-heading-md">
        Délais moyens par domaine
      </h2>

      {/* Légende : un graphique à deux séries en a toujours une (la couleur ne suffit pas) */}
      <ul className={styles.legende} aria-hidden="true">
        {SERIES.map(({ cle, libelle, classe }) => (
          <li key={cle}>
            <span className={`${styles.pastille} ${styles[classe]}`} />
            {libelle}
          </li>
        ))}
      </ul>

      {/* Graphique : barres verticales groupées, une colonne par domaine. Masqué aux lecteurs
          d'écran, qui lisent le tableau ci-dessous à la place. */}
      <div className={styles.graphique} aria-hidden="true">
        {domaines.map((ligne) => (
          <div key={ligne.domaine} className={styles.groupe}>
            <div className={styles.barres}>
              {SERIES.map(({ cle, libelle, classe }) => {
                const { moyenneMinutes, nbTickets } = ligne[cle];
                const hauteur = ((moyenneMinutes ?? 0) / maximum) * 100;
                return (
                  <div
                    key={cle}
                    className={styles.emplacement}
                    title={
                      moyenneMinutes === null
                        ? `${libelle} : aucun ticket`
                        : `${libelle} : ${duree(moyenneMinutes)} en moyenne sur ${pluriel(nbTickets, 'ticket')}`
                    }
                  >
                    <span className={`${styles.valeur} chiffres`}>{duree(moyenneMinutes)}</span>
                    <span
                      className={`${styles.barre} ${styles[classe]}`}
                      // La place de la valeur (20 px) est retirée : la plus grande barre tient sous elle
                      style={{ height: `calc((100% - 20px) * ${hauteur / 100})` }}
                    />
                  </div>
                );
              })}
            </div>
            <span className={styles.domaine} title={LIBELLES_DOMAINE[ligne.domaine]}>
              {LIBELLES_DOMAINE[ligne.domaine] ?? ligne.domaine}
            </span>
          </div>
        ))}
      </div>

      <table className="visuellement-cache">
        <caption>Délais moyens par domaine, en heures ouvrées</caption>
        <thead>
          <tr>
            <th scope="col">Domaine</th>
            {SERIES.map(({ cle, libelle }) => (
              <th key={cle} scope="col">
                {libelle}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {domaines.map((ligne) => (
            <tr key={ligne.domaine}>
              <th scope="row">{LIBELLES_DOMAINE[ligne.domaine] ?? ligne.domaine}</th>
              {SERIES.map(({ cle }) => {
                const { moyenneMinutes, nbTickets } = ligne[cle];
                return (
                  <td key={cle}>
                    {moyenneMinutes === null
                      ? 'aucun ticket'
                      : `${duree(moyenneMinutes)} sur ${pluriel(nbTickets, 'ticket')}`}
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
