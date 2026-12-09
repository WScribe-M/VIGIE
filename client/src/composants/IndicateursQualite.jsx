import { Copy, Star } from 'lucide-react';
import { TRAIT_ICONE } from '../styles/icones.js';
import { LIBELLES_CANAL } from '../styles/libelles.js';
import styles from './IndicateursQualite.module.css';

// Ordre et couleurs de la fiche 09 : Vigie · E-mail · Téléphone · Sur place, --color-chart-1, -2, -4,
// -5. La couleur est toujours doublée d'un libellé.
const CANAUX_AFFICHES = [
  { canal: 'APPLICATION', couleur: 'var(--color-chart-1)' },
  { canal: 'EMAIL', couleur: 'var(--color-chart-2)' },
  { canal: 'TELEPHONE', couleur: 'var(--color-chart-4)' },
  { canal: 'DIRECT', couleur: 'var(--color-chart-5)' },
];

const NBSP = '\u00a0';
const pluriel = (nombre, mot) => `${nombre}${NBSP}${mot}${nombre > 1 ? 's' : ''}`;
// « 12 % » : espace insécable avant le signe (design system) ; « — » sans dénominateur
const pourcent = (taux) => (taux === null ? '—' : `${taux}${NBSP}%`);

/**
 * Indicateurs de qualité du Pilotage (VIGIE-34, fiche 09) :
 * taux de requalification et de réouverture, doublons évités, satisfaction moyenne et canal d'origine.
 * Le composant n'appelle pas l'API : la page charge GET /api/pilotage/qualite et lui passe le résultat.
 *
 * @param qualite réponse de l'API (voir server/docs/openapi.yaml, /pilotage/qualite)
 */
export function IndicateursQualite({ qualite }) {
  const { requalification, reouverture, canaux, doublonsEvites, satisfaction } = qualite;
  const nbParCanal = Object.fromEntries(canaux.map(({ canal, nbTickets }) => [canal, nbTickets]));
  const totalCanaux = canaux.reduce((somme, { nbTickets }) => somme + nbTickets, 0);

  return (
    <>
      <div className={styles.kpis}>
        <div className={styles.carte}>
          <div className={styles.titre}>
            <span>Satisfaction moyenne</span>
            <Star size={18} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
          </div>
          <strong className="text-numeric-xl chiffres">
            {satisfaction.moyenne === null
              ? '—'
              : `${String(satisfaction.moyenne).replace('.', ',')}/5`}
          </strong>
          <p className={`${styles.detail} chiffres`}>
            {satisfaction.nbAvis === 0 ? 'Aucun avis' : `sur ${satisfaction.nbAvis}${NBSP}avis`}
          </p>
        </div>

        <div className={styles.carte}>
          <div className={styles.titre}>
            <span>Doublons évités</span>
            <Copy size={18} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
          </div>
          <strong className="text-numeric-xl chiffres">{doublonsEvites}</strong>
          <p className={styles.detail}>signalements rattachés via « Je suis aussi concerné »</p>
        </div>
      </div>

      <div className={styles.grille}>
        <section className={styles.carte} aria-label="Taux de requalification et de réouverture">
          <div className={styles.taux}>
            <div>
              <span className={styles.libelleTaux}>Taux de requalification</span>
              <strong className={`${styles.valeurTaux} chiffres`}>
                {pourcent(requalification.taux)}
              </strong>
              <p className={`${styles.detail} chiffres`}>
                {pluriel(requalification.nbTickets, 'ticket')}
              </p>
            </div>
            <div>
              <span className={styles.libelleTaux}>Taux de réouverture</span>
              <strong className={`${styles.valeurTaux} chiffres`}>
                {pourcent(reouverture.taux)}
              </strong>
              <p className={`${styles.detail} chiffres`}>
                {pluriel(reouverture.nbTickets, 'réouverture')} sur {reouverture.termines}
                {NBSP}
                {reouverture.termines > 1 ? 'tickets terminés' : 'ticket terminé'}
              </p>
            </div>
          </div>
        </section>

        <section className={styles.carte} aria-labelledby="canal-titre">
          <h2 id="canal-titre" className="text-heading-md">
            Canal d’origine
          </h2>
          {/* Barre empilée masquée aux lecteurs d'écran : la légende ci-dessous porte les valeurs */}
          <div className={styles.barre} aria-hidden="true">
            {CANAUX_AFFICHES.filter(({ canal }) => nbParCanal[canal] > 0).map(
              ({ canal, couleur }) => (
                <span
                  key={canal}
                  style={{ flexGrow: nbParCanal[canal], background: couleur }}
                  title={`${LIBELLES_CANAL[canal]} : ${nbParCanal[canal]}`}
                />
              ),
            )}
          </div>
          <ul className={styles.legende}>
            {CANAUX_AFFICHES.map(({ canal, couleur }) => (
              <li key={canal}>
                <span
                  className={styles.pastille}
                  style={{ background: couleur }}
                  aria-hidden="true"
                />
                {LIBELLES_CANAL[canal]}
                <strong className="chiffres">
                  {nbParCanal[canal] ?? 0}
                  {totalCanaux > 0 &&
                    ` (${Math.round(((nbParCanal[canal] ?? 0) / totalCanaux) * 100)}${NBSP}%)`}
                </strong>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
