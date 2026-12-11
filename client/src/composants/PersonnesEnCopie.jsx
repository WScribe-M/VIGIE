import { X } from 'lucide-react';
import { useCallback } from 'react';
import { appelerApi } from '../api.js';
import { TRAIT_ICONE } from '../styles/icones.js';
import { ChampDemandeur } from './ChampDemandeur.jsx';
import styles from './PersonnesEnCopie.module.css';

const LIMITE_COPIES = 20;
const chercherCollegues = (q) =>
  appelerApi(`/utilisateurs/collegues?${new URLSearchParams({ q })}`);
const detailCollegue = () => 'Client';

/** Sélection multiple VIGIE-28 ; réutilise la recherche accessible de VIGIE-14. */
export function PersonnesEnCopie({ personnes, onChange, rechercher = chercherCollegues }) {
  const chercherDisponibles = useCallback(
    async (q) => {
      const resultat = await rechercher(q);
      return resultat.filter((personne) => !personnes.some((p) => p._id === personne._id));
    },
    [personnes, rechercher],
  );
  function ajouter(personne) {
    if (!personne || personnes.length >= LIMITE_COPIES) return;
    if (personnes.some((p) => p._id === personne._id)) return;
    onChange([...personnes, personne]);
  }
  return (
    <div className={styles.champ}>
      {personnes.length > 0 && (
        <ul className={styles.choisies} aria-label="Personnes en copie sélectionnées">
          {personnes.map((personne) => (
            <li key={personne._id} className={styles.puce}>
              <span>
                {personne.prenom} {personne.nom}
              </span>
              <button
                type="button"
                aria-label={`Retirer ${personne.prenom} ${personne.nom}`}
                onClick={() => onChange(personnes.filter((p) => p._id !== personne._id))}
              >
                <X size={14} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {personnes.length < LIMITE_COPIES && (
        <ChampDemandeur
          libelle="Personnes en copie (facultatif)"
          aide="Informez des collègues : ils pourront consulter ce ticket, commenter et recevoir ses notifications."
          rechercher={chercherDisponibles}
          onChoisir={ajouter}
          valeur={null}
          texteDetail={detailCollegue}
          placeholder="Rechercher un collègue…"
          messageVide="Aucun autre collègue trouvé."
          messageErreur="Recherche indisponible."
        />
      )}
      {personnes.length === LIMITE_COPIES && (
        <p className={styles.aide}>20 personnes en copie au maximum.</p>
      )}
    </div>
  );
}
