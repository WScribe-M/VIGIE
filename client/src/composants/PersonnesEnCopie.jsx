import { CircleAlert, Search, X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { appelerApi } from '../api.js';
import { TRAIT_ICONE } from '../styles/icones.js';
import styles from './PersonnesEnCopie.module.css';

export function PersonnesEnCopie({ personnes, onChange }) {
  const id = useId();
  const [texte, setTexte] = useState('');
  const [resultats, setResultats] = useState(null);
  const [ouvert, setOuvert] = useState(false);
  const recherche = texte.trim();
  useEffect(() => {
    if (recherche.length < 2) return;
    let annule = false;
    const minuteur = setTimeout(() => {
      appelerApi(`/utilisateurs/collegues?${new URLSearchParams({ q: recherche })}`)
        .then((liste) => {
          if (!annule) setResultats({ recherche, liste });
        })
        .catch(() => {
          if (!annule) setResultats({ recherche, erreur: true });
        });
    }, 300);
    return () => {
      annule = true;
      clearTimeout(minuteur);
    };
  }, [recherche]);

  const actuel = resultats?.recherche === recherche ? resultats : null;
  const liste = (actuel?.liste ?? []).filter(
    (p) => !personnes.some((choisie) => choisie._id === p._id),
  );
  function ajouter(personne) {
    if (personnes.length >= 20) return;
    onChange([...personnes, personne]);
    setTexte('');
    setResultats(null);
    setOuvert(false);
  }
  return (
    <div className={styles.champ}>
      <label htmlFor={id} className={styles.libelle}>
        Personnes en copie (facultatif)
      </label>
      <p className={styles.aide}>
        Informez des collègues : ils pourront consulter ce ticket et recevront ses notifications.
      </p>
      {personnes.length > 0 && (
        <ul className={styles.choisies} aria-label="Personnes en copie sélectionnées">
          {personnes.map((p) => (
            <li key={p._id} className={styles.puce}>
              {p.prenom} {p.nom}
              <button
                type="button"
                aria-label={`Retirer ${p.prenom} ${p.nom}`}
                onClick={() => onChange(personnes.filter((x) => x._id !== p._id))}
              >
                <X size={14} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {personnes.length < 20 && (
        <div className={styles.recherche}>
          <Search size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
          <input
            id={id}
            type="text"
            value={texte}
            autoComplete="off"
            placeholder="Rechercher un collègue…"
            role="combobox"
            aria-expanded={ouvert && recherche.length >= 2}
            aria-controls={`${id}-resultats`}
            onChange={(e) => {
              setTexte(e.target.value);
              setOuvert(true);
            }}
            onFocus={() => setOuvert(true)}
            onBlur={() => setOuvert(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOuvert(false);
              if (e.key === 'Enter') {
                e.preventDefault();
                if (ouvert && liste.length) ajouter(liste[0]);
              }
            }}
          />
          {ouvert && recherche.length >= 2 && (
            <div
              className={styles.panneau}
              id={`${id}-resultats`}
              onMouseDown={(e) => e.preventDefault()}
            >
              {!actuel ? (
                <p>Recherche en cours…</p>
              ) : actuel.erreur ? (
                <p className={styles.erreur}>
                  <CircleAlert size={14} strokeWidth={TRAIT_ICONE} /> Recherche indisponible.
                </p>
              ) : liste.length === 0 ? (
                <p>Aucun autre collègue trouvé.</p>
              ) : (
                <ul>
                  {liste.map((p) => (
                    <li key={p._id}>
                      <button type="button" onClick={() => ajouter(p)}>
                        {p.prenom} {p.nom}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
