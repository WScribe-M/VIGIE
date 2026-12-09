import { IconeService } from '../styles/icones.js';
import { LIBELLES_DOMAINE } from '../styles/libelles.js';
import { Avatar } from './Avatar.jsx';
import { PriorityBadge } from './PriorityBadge.jsx';
import styles from './VolumetrieCharge.module.css';

// Fiche 09 : « Par domaine » aux couleurs --color-chart-1 à -5, dans l'ordre des domaines
const COULEURS_DOMAINE = {
  RESEAU: 'var(--color-chart-1)',
  INFRASTRUCTURE: 'var(--color-chart-2)',
  APPLICATIF: 'var(--color-chart-3)',
  BASE_DE_DONNEES: 'var(--color-chart-4)',
  A_QUALIFIER: 'var(--color-chart-5)',
};

const SERIES = [
  { cle: 'crees', libelle: 'Créés', couleur: 'var(--color-chart-1)' },
  { cle: 'resolus', libelle: 'Résolus', couleur: 'var(--color-chart-3)' },
];

const pluriel = (nombre, mot) => `${nombre}\u00a0${mot}${nombre > 1 ? 's' : ''}`;

// Barre horizontale : la longueur est la part du maximum de la série (la couleur ne porte rien d'autre)
function Barre({ valeur, maximum, couleur }) {
  return (
    <span className={styles.piste} aria-hidden="true">
      <span
        className={styles.remplissage}
        style={{ width: `${maximum > 0 ? (valeur / maximum) * 100 : 0}%`, background: couleur }}
      />
    </span>
  );
}

/**
 * « Évolution hebdomadaire » du Pilotage (VIGIE-33, fiche 09) : 8 semaines, deux barres par semaine
 * (créés, résolus), axe de 28 px à gauche, grille pointillée, ligne de base pleine.
 * Placée par la page à côté de « Tickets ouverts par statut » (grille 4fr / 8fr).
 *
 * @param semaines `semaines` de GET /api/pilotage/volumetrie : [{ cle, numero, debut, crees, resolus }]
 */
export function EvolutionHebdomadaire({ semaines }) {
  // Axe en quatre intervalles entiers : le sommet est le plus petit multiple de 4 qui contient le maximum
  const maximum = Math.max(0, ...semaines.flatMap(({ crees, resolus }) => [crees, resolus]));
  const sommet = Math.max(4, Math.ceil(maximum / 4) * 4);
  const graduations = [0, 1, 2, 3, 4].map((i) => ({ valeur: (sommet / 4) * i, pourcent: i * 25 }));

  return (
    <section className={styles.carte} aria-labelledby="evolution-titre">
      <h2 id="evolution-titre" className="text-heading-md">
        Évolution hebdomadaire
      </h2>
      <ul className={styles.legende} aria-hidden="true">
        {SERIES.map(({ cle, libelle, couleur }) => (
          <li key={cle}>
            <span className={styles.pastille} style={{ background: couleur }} />
            {libelle}
          </li>
        ))}
      </ul>

      {/* Graphique masqué aux lecteurs d'écran, qui lisent le tableau ci-dessous à la place */}
      <div className={styles.graphique} aria-hidden="true">
        <div className={styles.axe}>
          {graduations.map(({ valeur, pourcent }) => (
            <span key={pourcent} className="chiffres" style={{ bottom: `${pourcent}%` }}>
              {valeur}
            </span>
          ))}
        </div>
        <div className={styles.trace}>
          {graduations.map(({ pourcent }) => (
            <span
              key={pourcent}
              className={pourcent === 0 ? styles.base : styles.ligne}
              style={{ bottom: `${pourcent}%` }}
            />
          ))}
          <div className={styles.colonnes}>
            {semaines.map((semaine) => (
              <div key={semaine.cle} className={styles.semaine}>
                {SERIES.map(({ cle, libelle, couleur }) => (
                  <span
                    key={cle}
                    className={styles.colonne}
                    style={{ height: `${(semaine[cle] / sommet) * 100}%`, background: couleur }}
                    title={`${libelle} : ${pluriel(semaine[cle], 'ticket')}`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className={styles.etiquettes}>
          {semaines.map((semaine) => (
            <span key={semaine.cle} className="chiffres">
              S{semaine.numero}
            </span>
          ))}
        </div>
      </div>

      <table className="visuellement-cache">
        <caption>Tickets créés et résolus par semaine</caption>
        <thead>
          <tr>
            <th scope="col">Semaine</th>
            <th scope="col">Créés</th>
            <th scope="col">Résolus</th>
          </tr>
        </thead>
        <tbody>
          {semaines.map((semaine) => (
            <tr key={semaine.cle}>
              <th scope="row">S{semaine.numero}</th>
              <td>{semaine.crees}</td>
              <td>{semaine.resolus}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/**
 * Volumétrie et charge du Pilotage (VIGIE-33, fiche 09) : charge par technicien, répartition par
 * priorité et par domaine, services les plus touchés. (L'évolution hebdomadaire est un composant à
 * part, placé à côté des statuts.)
 * Le composant n'appelle pas l'API : la page charge GET /api/pilotage/volumetrie et lui passe le résultat.
 *
 * @param volumetrie réponse de l'API (voir server/docs/openapi.yaml, /pilotage/volumetrie)
 */
export function VolumetrieCharge({ volumetrie }) {
  const { priorites, domaines, services, charge } = volumetrie;
  const max = (liste) => Math.max(0, ...liste.map(({ nbTickets }) => nbTickets));

  return (
    <>
      <div className={styles.grille}>
        <section className={styles.carte} aria-labelledby="charge-titre">
          <h2 id="charge-titre" className="text-heading-md">
            Charge par technicien
          </h2>
          {charge.length === 0 ? (
            <p className={styles.note}>Aucun gestionnaire actif.</p>
          ) : (
            <ul className={styles.liste}>
              {charge.map((personne) => (
                <li key={personne.id} className={styles.ligneCharge}>
                  <div className={styles.personne}>
                    <Avatar
                      id={personne.id}
                      prenom={personne.prenom}
                      nom={personne.nom}
                      taille={24}
                    />
                    <span className={styles.nom}>
                      {`${personne.prenom} ${personne.nom}`.trim()}
                    </span>
                    <strong className="chiffres">{personne.nbTickets}</strong>
                  </div>
                  <Barre
                    valeur={personne.nbTickets}
                    maximum={max(charge)}
                    couleur="var(--color-chart-2)"
                  />
                </li>
              ))}
            </ul>
          )}
          <p className={styles.note}>Tickets en cours ou en attente du demandeur.</p>
        </section>

        <section className={styles.carte} aria-labelledby="priorite-titre">
          <h2 id="priorite-titre" className="text-heading-md">
            Répartition par priorité
          </h2>
          <ul className={styles.liste}>
            {priorites.map(({ priorite, nbTickets }) => (
              <li key={priorite} className={styles.ligneRepartition}>
                <PriorityBadge priorite={priorite} />
                <Barre valeur={nbTickets} maximum={max(priorites)} couleur="var(--color-chart-6)" />
                <strong className="chiffres">{nbTickets}</strong>
              </li>
            ))}
          </ul>
          <h3 className={styles.sousTitre}>Par domaine</h3>
          <ul className={styles.liste}>
            {domaines.map(({ domaine, nbTickets }) => (
              <li key={domaine} className={styles.ligneRepartition}>
                <span className={styles.libelleDomaine}>{LIBELLES_DOMAINE[domaine]}</span>
                <Barre
                  valeur={nbTickets}
                  maximum={max(domaines)}
                  couleur={COULEURS_DOMAINE[domaine]}
                />
                <strong className="chiffres">{nbTickets}</strong>
              </li>
            ))}
          </ul>
        </section>

        <section className={styles.carte} aria-labelledby="services-titre">
          <h2 id="services-titre" className="text-heading-md">
            Services les plus touchés
          </h2>
          <ol className={styles.classement}>
            {services.map((service, rang) => (
              <li key={service.id} className={styles.ligneService}>
                <span className={`${styles.rang} chiffres`}>{rang + 1}</span>
                <IconeService nom={service.nom} size={18} />
                <span className={styles.nom} title={service.nom}>
                  {service.nom}
                </span>
                <strong className="chiffres">{service.nbTickets}</strong>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
