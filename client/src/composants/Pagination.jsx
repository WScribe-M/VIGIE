import { ChevronLeft, ChevronRight } from 'lucide-react';
import { TRAIT_ICONE } from '../styles/icones.js';
import styles from './Pagination.module.css';

const ESPACE = ' ';

// Pages affichées : la première, la dernière et celles autour de la page courante ; « … » entre
function pagesAffichees(page, totalPages) {
  const gardees = new Set([1, totalPages, page - 1, page, page + 1]);
  const pages = [...gardees].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  return pages.flatMap((p, i) => (i > 0 && p - pages[i - 1] > 1 ? ['…', p] : [p]));
}

/**
 * Pied de tableau (docs/ecrans/08) : « 1–10 sur 45 tickets », pages et taille de page.
 * La pagination se fait côté serveur : `total` est le nombre de résultats, toutes pages confondues.
 *
 * @param page page courante (à partir de 1)
 * @param parPage taille de page
 * @param total nombre de résultats
 * @param nom pluriel affiché après le total (« tickets »)
 * @param onChange appelé avec la page choisie
 * @param onChangeParPage appelé avec la taille choisie ; sans lui, pas de sélecteur
 */
export function Pagination({ page, parPage, total, nom = 'tickets', onChange, onChangeParPage }) {
  const totalPages = Math.max(1, Math.ceil(total / parPage));
  const debut = total ? (page - 1) * parPage + 1 : 0;
  const fin = Math.min(page * parPage, total);

  return (
    <nav className={styles.pied} aria-label="Pagination">
      <p className={`${styles.resume} chiffres`}>
        {debut}–{fin} sur {total}
        {ESPACE}
        {nom}
      </p>
      {totalPages > 1 && (
        <ul className={styles.pages}>
          <li>
            <button
              type="button"
              className={styles.page}
              onClick={() => onChange(page - 1)}
              disabled={page <= 1}
              aria-label="Page précédente"
            >
              <ChevronLeft size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
            </button>
          </li>
          {pagesAffichees(page, totalPages).map((p, i) => (
            <li key={`${p}-${i}`}>
              {p === '…' ? (
                <span className={styles.points} aria-hidden="true">
                  …
                </span>
              ) : (
                <button
                  type="button"
                  className={`${styles.page} ${p === page ? styles.courante : ''} chiffres`}
                  onClick={() => onChange(p)}
                  aria-current={p === page ? 'page' : undefined}
                  aria-label={`Page ${p}`}
                >
                  {p}
                </button>
              )}
            </li>
          ))}
          <li>
            <button
              type="button"
              className={styles.page}
              onClick={() => onChange(page + 1)}
              disabled={page >= totalPages}
              aria-label="Page suivante"
            >
              <ChevronRight size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
            </button>
          </li>
        </ul>
      )}
      {onChangeParPage && (
        <select
          className={styles.taille}
          aria-label="Tickets par page"
          value={parPage}
          onChange={(event) => onChangeParPage(Number(event.target.value))}
        >
          {[10, 25, 50].map((n) => (
            <option key={n} value={n}>
              {n} par page
            </option>
          ))}
        </select>
      )}
    </nav>
  );
}
