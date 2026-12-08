import styles from './Interrupteur.module.css';

/**
 * Interrupteur actif / inactif (fiche 12, colonne « État ») : 32 × 18, rond blanc de 14 px.
 * Un vrai bouton `role="switch"` : Espace ou Entrée le bascule, le lecteur d'écran annonce son état.
 * Le texte « Actif » / « Inactif » est affiché à côté : l'état n'est jamais porté par la couleur seule.
 *
 * @param actif    état affiché
 * @param onChange (nouvelEtat) => void
 * @param libelle  nom lu par le lecteur d'écran (« Compte de Léa Martin »)
 * @param disabled bascule impossible (ex. son propre compte) ; `title` peut expliquer pourquoi
 */
export function Interrupteur({ actif, onChange, libelle, disabled, title }) {
  return (
    <span className={styles.racine} title={title}>
      <button
        type="button"
        role="switch"
        aria-checked={actif}
        aria-label={libelle}
        className={`${styles.interrupteur} ${actif ? styles.actif : ''}`}
        onClick={() => onChange(!actif)}
        disabled={disabled}
      >
        <span className={styles.rond} aria-hidden="true" />
      </button>
      <span className={styles.texte} aria-hidden="true">
        {actif ? 'Actif' : 'Inactif'}
      </span>
    </span>
  );
}
