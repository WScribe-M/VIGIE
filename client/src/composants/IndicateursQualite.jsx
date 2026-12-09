import { Clock3, Copy, Star } from 'lucide-react';
import { TRAIT_ICONE } from '../styles/icones.js';
import { LIBELLES_CANAL } from '../styles/libelles.js';
import styles from './IndicateursQualite.module.css';

// Une couleur par canal (fiche 09 : --color-chart-1, -2, -4, -5), toujours doublée d'un libellé
const COULEURS_CANAL = {
  APPLICATION: 'var(--color-chart-1)',
  TELEPHONE: 'var(--color-chart-2)',
  EMAIL: 'var(--color-chart-4)',
  DIRECT: 'var(--color-chart-5)',
};

const NBSP = ' ';
const pluriel = (nombre, mot) => `${nombre}${NBSP}${mot}${nombre > 1 ? 's' : ''}`;
// « 12 % » : espace insécable avant le signe (design system) ; « — » sans dénominateur
const pourcent = (taux) => (taux === null ? '—' : `${taux}${NBSP}%`);

/**
 * Indicateurs de qualité du Pilotage (VIGIE-26, fiche 09) : taux de retard, de requalification et de
 * réouverture, doublons évités, satisfaction moyenne et canal d'origine.
 * Le composant n'appelle pas l'API : la page charge GET /api/pilotage/qualite et lui passe le résultat.
 *
 * @param qualite réponse de l'API (voir server/docs/openapi.yaml, /pilotage/qualite)
 */
export function IndicateursQualite({ qualite }) {
  const { retard, requalification, reouverture, canaux, doublonsEvites, satisfaction } = qualite;
  const totalCanaux = canaux.reduce((somme, { nbTickets }) => somme + nbTickets, 0);

  return (
    <>
      <div className={styles.kpis}>
        <div className={`${styles.carte} ${styles.alerte}`}>
          <div className={styles.titre}>
            <span>Tickets en retard</span>
            <Clock3 size={18} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
          </div>
          <strong className="text-numeric-xl chiffres">{pourcent(retard.taux)}</strong>
          <p className={`${styles.detail} chiffres`}>
            {retard.enRetard} en retard sur {pluriel(retard.ouverts, 'ticket')} ouvert
            {retard.ouverts > 1 ? 's' : ''}
          </p>
        </div>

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
            {satisfaction.nbAvis === 0
              ? 'Aucun avis'
              : `sur ${pluriel(satisfaction.nbAvis, 'avis')}`}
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
        <section className={styles.carte} aria-labelledby="taux-titre">
          <h2 id="taux-titre" className="text-heading-md">
            Taux de requalification et de réouverture
          </h2>
          <div className={styles.taux}>
            <div>
              <span className={styles.libelleTaux}>Taux de requalification</span>
              <strong className={`${styles.valeurTaux} chiffres`}>
                {pourcent(requalification.taux)}
              </strong>
              <p className={`${styles.detail} chiffres`}>
                {requalification.nbTickets} sur {pluriel(requalification.total, 'ticket')}
              </p>
            </div>
            <div>
              <span className={styles.libelleTaux}>Taux de réouverture</span>
              <strong className={`${styles.valeurTaux} chiffres`}>
                {pourcent(reouverture.taux)}
              </strong>
              <p className={`${styles.detail} chiffres`}>
                {pluriel(reouverture.nbTickets, 'contestation')} sur {reouverture.termines}{' '}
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
            {canaux
              .filter(({ nbTickets }) => nbTickets > 0)
              .map(({ canal, nbTickets }) => (
                <span
                  key={canal}
                  style={{ flexGrow: nbTickets, background: COULEURS_CANAL[canal] }}
                  title={`${LIBELLES_CANAL[canal]} : ${nbTickets}`}
                />
              ))}
          </div>
          <ul className={styles.legende}>
            {canaux.map(({ canal, nbTickets }) => (
              <li key={canal}>
                <span
                  className={styles.pastille}
                  style={{ background: COULEURS_CANAL[canal] }}
                  aria-hidden="true"
                />
                {LIBELLES_CANAL[canal]}
                <strong className="chiffres">
                  {nbTickets}
                  {totalCanaux > 0 && ` (${Math.round((nbTickets / totalCanaux) * 100)}${NBSP}%)`}
                </strong>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
