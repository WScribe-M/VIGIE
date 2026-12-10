import { Avatar } from './Avatar.jsx';
import styles from './RequalificationsDemandeurs.module.css';

/**
 * « Requalifications par demandeur » du Pilotage (VIGIE-26) : repère les demandeurs dont la priorité
 * est souvent requalifiée par le support. Une ligne par demandeur : tickets, requalifications, taux.
 * Le composant n'appelle pas l'API : la page charge GET /api/pilotage/requalifications.
 *
 * @param demandeurs `demandeurs` de l'API : [{ id, prenom, nom, nbTickets, nbRequalifications, taux }]
 */
export function RequalificationsDemandeurs({ demandeurs }) {
  return (
    <section className={styles.carte} aria-labelledby="requalifications-titre">
      <h2 id="requalifications-titre" className="text-heading-md">
        Requalifications par demandeur
      </h2>
      {demandeurs.length === 0 ? (
        <p className={styles.note}>Aucune priorité requalifiée pour le moment.</p>
      ) : (
        <table className={styles.tableau}>
          <thead>
            <tr>
              <th scope="col">Demandeur</th>
              <th scope="col" className={styles.nombre}>
                Tickets
              </th>
              <th scope="col" className={styles.nombre}>
                Requalifications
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
                      <Avatar
                        id={demandeur.id}
                        prenom={demandeur.prenom}
                        nom={demandeur.nom}
                        taille={24}
                      />
                      <span className={styles.nom} title={nomComplet || 'Demandeur inconnu'}>
                        {nomComplet || 'Demandeur inconnu'}
                      </span>
                    </span>
                  </th>
                  <td className={`${styles.nombre} chiffres`}>{demandeur.nbTickets}</td>
                  <td className={`${styles.nombre} chiffres`}>{demandeur.nbRequalifications}</td>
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
        Requalifications de priorité rapportées au nombre de tickets du demandeur.
      </p>
    </section>
  );
}
