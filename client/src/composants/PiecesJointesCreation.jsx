import { useState } from 'react';

const MAX_FICHIERS = 5;
const MAX_TAILLE = 5 * 1024 * 1024;
const EXTENSIONS = /\.(png|jpe?g|pdf|txt|log|csv|docx|xlsx)$/i;

export function PiecesJointesCreation({ fichiers, onChange }) {
  const [erreur, setErreur] = useState('');

  function choisir(event) {
    const selection = Array.from(event.target.files ?? []);
    const tous = [...fichiers, ...selection];

    if (tous.length > MAX_FICHIERS) {
      setErreur('Maximum 5 fichiers par ticket.');
      event.target.value = '';
      return;
    }

    if (tous.some((fichier) => fichier.size > MAX_TAILLE)) {
      setErreur('Chaque fichier doit faire au maximum 5 Mo.');
      event.target.value = '';
      return;
    }

    if (tous.some((fichier) => !EXTENSIONS.test(fichier.name))) {
      setErreur('Format non autorisé. Formats acceptés : PNG, JPG, PDF, TXT, LOG, CSV, DOCX et XLSX.');
      event.target.value = '';
      return;
    }

    setErreur('');
    onChange(tous);
    event.target.value = '';
  }

  return (
    <section aria-label="Pièces jointes">
      <label htmlFor="pieces-jointes-creation">
        <strong>Pièces jointes (facultatif)</strong>
      </label>
      <p>Ajoutez une capture d'écran ou un fichier de log.</p>
      <p>5 fichiers maximum, 5 Mo par fichier.</p>
      <input
        id="pieces-jointes-creation"
        type="file"
        multiple
        accept=".png,.jpg,.jpeg,.pdf,.txt,.log,.csv,.docx,.xlsx"
        onChange={choisir}
        aria-describedby={erreur ? 'erreur-pieces-jointes' : undefined}
      />
      {erreur && (
        <p id="erreur-pieces-jointes" role="alert">
          {erreur}
        </p>
      )}
      {fichiers.length > 0 && (
        <ul>
          {fichiers.map((fichier, index) => (
            <li key={`${fichier.name}-${index}`}>
              {fichier.name} ({(fichier.size / 1024).toFixed(0)} Ko){' '}
              <button
                type="button"
                onClick={() => onChange(fichiers.filter((_, i) => i !== index))}
              >
                Retirer
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}