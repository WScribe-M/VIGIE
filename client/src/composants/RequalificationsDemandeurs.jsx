import { Avatar } from './Avatar.jsx';
import styles from './RequalificationsDemandeurs.module.css';

/**
 * « Requalifications par demandeur » du Pilotage (VIGIE-26) : repère les demandeurs dont la priorité
 * est souvent abaissée par le support. Une ligne par demandeur : tickets, tickets requalifiés à la
 * baisse, taux.
 * Le composant n'appelle pas l'API : la page charge GET /api/pilotage/requalifications.
 *
 * @param demandeurs `demandeurs` de l'API : [{ id, prenom, nom, nbTickets, nbRequalifies, taux }]
 */
export function RequalificationsDemandeurs({ demandeurs }) {
  return (
    <section className={styles.carte} aria-labelledby="requalifications-titre">
      <h2 id="requalifications-titre" className="text-heading-md">
        Requalifications par demandeur
      </h2>
      {demandeurs.length === 0 ? (
        <p className={styles.note}>Aucune priorité abaissée pour le moment.</p>
      ) : (
        <table className={styles.tableau}>
          <thead>
            <tr>
              <th scope="col">Demandeur</th>
              <th scope="col" className={styles.nombre}>
                Tickets
              </th>
              <th scope="col" className={styles.nombre}>
                Requalifiés à la baisse
              </th>
              <th scope="col" className={styles.nombre}>
                Taux
              </th>
            </tr>
          </thead>
          <tbody>
            {demandeurs.map((demandeur) => {
              const nomComplet = `${demandeur.prenom} ${demandeur.nom}`.trim();
              return (
                <tr key={demandeur.id}>
                  <th scope="row">
                    <span className={styles.personne}>
                      {/* Sans nom, l'avatar dirait « Non assigné » : on n'en affiche pas */}
                      {nomComplet && (
                        <Avatar
                          id={demandeur.id}
                          prenom={demandeur.prenom}
                          nom={demandeur.nom}
                          taille={24}
                        />
                      )}
                      <span className={styles.nom} title={nomComplet || 'Demandeur inconnu'}>
                        {nomComplet || 'Demandeur inconnu'}
                      </span>
                    </span>
                  </th>
                  <td className={`${styles.nombre} chiffres`}>{demandeur.nbTickets}</td>
                  <td className={`${styles.nombre} chiffres`}>{demandeur.nbRequalifies}</td>
                  <td className={`${styles.nombre} ${styles.taux} chiffres`}>
                    {demandeur.taux}&nbsp;%
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className={styles.note}>
        Tickets dont la priorité a été abaissée par le support, sur les tickets déclarés par le
        demandeur lui-même.
      </p>
    </section>
  );
}
