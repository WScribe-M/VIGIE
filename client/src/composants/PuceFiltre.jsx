import { ChevronDown, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { TRAIT_ICONE } from '../styles/icones.js';
import styles from './PuceFiltre.module.css';

/**
 * Puce de filtre à choix multiple (docs/ecrans/08, barre de filtres) : un bouton qui ouvre une liste
 * de cases à cocher. Active quand au moins une valeur est cochée : bordure Pétrole, fond clair,
 * « Priorité : Haute, Critique » et une croix qui efface le filtre. Échap, un clic à côté ou la touche
 * Tab qui sort de la puce ferme la liste.
 *
 * @param libelle nom du filtre (« Priorité »)
 * @param valeurs valeurs cochées
 * @param options [{ valeur, libelle }]
 * @param onChange appelé avec la nouvelle liste de valeurs
 */
export function PuceFiltre({ libelle, valeurs, options, onChange }) {
  const id = useId();
  const [ouverte, setOuverte] = useState(false);
  const racine = useRef(null);
  const choisies = options.filter((option) => valeurs.includes(option.valeur));
  const active = choisies.length > 0;

  // Ferme au clic en dehors et à Échap (le focus revient alors sur la puce)
  useEffect(() => {
    if (!ouverte) return undefined;
    const surClic = (event) => {
      if (!racine.current?.contains(event.target)) setOuverte(false);
    };
    const surTouche = (event) => {
      if (event.key !== 'Escape') return;
      setOuverte(false);
      racine.current?.querySelector('button')?.focus();
    };
    document.addEventListener('mousedown', surClic);
    document.addEventListener('keydown', surTouche);
    return () => {
      document.removeEventListener('mousedown', surClic);
      document.removeEventListener('keydown', surTouche);
    };
  }, [ouverte]);

  // Le focus quitte la puce et sa liste (Tab) : on ferme, comme au clic à côté
  function surSortie(event) {
    if (!racine.current?.contains(event.relatedTarget)) setOuverte(false);
  }

  function basculer(valeur) {
    onChange(valeurs.includes(valeur) ? valeurs.filter((v) => v !== valeur) : [...valeurs, valeur]);
  }

  return (
    <div className={styles.racine} ref={racine} onBlur={surSortie}>
      <div className={`${styles.puce} ${active ? styles.active : ''}`}>
        <button
          type="button"
          className={styles.bouton}
          aria-expanded={ouverte}
          // La liste n'existe dans la page qu'une fois ouverte
          aria-controls={ouverte ? id : undefined}
          onClick={() => setOuverte(!ouverte)}
        >
          {active ? `${libelle} : ${choisies.map((o) => o.libelle).join(', ')}` : libelle}
          <ChevronDown size={14} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
        </button>
        {active && (
          <button
            type="button"
            className={styles.effacer}
            aria-label={`Effacer le filtre ${libelle}`}
            onClick={() => onChange([])}
          >
            <X size={14} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
          </button>
        )}
      </div>
      {ouverte && (
        <fieldset id={id} className={styles.liste}>
          <legend className="visuellement-cache">{libelle}</legend>
          {options.map((option) => (
            <label key={option.valeur} className={styles.option}>
              <input
                type="checkbox"
                checked={valeurs.includes(option.valeur)}
                onChange={() => basculer(option.valeur)}
              />
              {option.libelle}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
