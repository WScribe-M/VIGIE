import { Paperclip, UploadCloud } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Button } from './Button.jsx';
import styles from './FileDrop.module.css';

const EXTENSIONS = /\.(png|jpe?g|pdf|txt|log|csv|docx|xlsx)$/i;
const ACCEPT = '.png,.jpg,.jpeg,.pdf,.txt,.log,.csv,.docx,.xlsx';
const MAX_FICHIERS = 5;
const MAX_TAILLE = 5 * 1024 * 1024;

/** Zone de dépôt réutilisable du design system (formulaire de création). */
export function FileDrop({ fichiers = [], onChange = () => {}, disabled = false }) {
  const identifiant = useId();
  const champ = useRef(null);
  const [erreur, setErreur] = useState('');
  const [survol, setSurvol] = useState(false);

  function ajouter(selection) {
    const tous = [...fichiers, ...Array.from(selection ?? [])];
    if (tous.length > MAX_FICHIERS) {
      setErreur('Maximum 5 fichiers par ticket.');
    } else if (tous.some((fichier) => fichier.size > MAX_TAILLE)) {
      setErreur('Chaque fichier doit faire au maximum 5 Mo.');
    } else if (tous.some((fichier) => !EXTENSIONS.test(fichier.name))) {
      setErreur('Formats acceptés : PNG, JPG, PDF, TXT, LOG, CSV, DOCX et XLSX.');
    } else {
      setErreur('');
      onChange(tous);
    }
    if (champ.current) champ.current.value = '';
  }

  return (
    <div className={styles.conteneur}>
      <label className={styles.libelle} htmlFor={identifiant}>
        Pièces jointes (facultatif)
      </label>
      <div
        className={`${styles.zone} ${survol ? styles.survol : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setSurvol(true);
        }}
        onDragLeave={() => setSurvol(false)}
        onDrop={(event) => {
          event.preventDefault();
          setSurvol(false);
          if (!disabled) ajouter(event.dataTransfer.files);
        }}
      >
        <UploadCloud size={18} aria-hidden="true" />
        <span>Glissez un fichier ou </span>
        <label className={styles.parcourir} htmlFor={identifiant}>
          parcourez
        </label>
        <span> · 5 Mo max. par fichier, 5 fichiers</span>
        <input
          id={identifiant}
          ref={champ}
          className={styles.champ}
          type="file"
          multiple
          accept={ACCEPT}
          disabled={disabled}
          onChange={(event) => ajouter(event.target.files)}
          aria-describedby={erreur ? `${identifiant}-erreur` : undefined}
        />
      </div>
      {erreur && (
        <p id={`${identifiant}-erreur`} className={styles.erreur} role="alert">
          {erreur}
        </p>
      )}
      {fichiers.length > 0 && (
        <ul className={styles.liste}>
          {fichiers.map((fichier, index) => (
            <li className={styles.fichier} key={`${fichier.name}-${fichier.size}-${index}`}>
              <Paperclip size={16} aria-hidden="true" />
              <span className={styles.nom}>
                {fichier.name} · {(fichier.size / 1024).toFixed(0)} Ko
              </span>
              <Button
                variante="secondaire"
                taille="sm"
                disabled={disabled}
                onClick={() => onChange(fichiers.filter((_, position) => position !== index))}
              >
                Retirer
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
