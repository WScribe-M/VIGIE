import { Paperclip } from 'lucide-react';
import { Button } from './Button.jsx';
import styles from './FileDrop.module.css';
import { useState } from 'react';
import { jetonStocke } from '../api.js';

export function PiecesJointesTicket({ ticketId, piecesJointes = [] }) {
  const [erreur, setErreur] = useState('');
  const [telechargement, setTelechargement] = useState(null);

  if (!piecesJointes.length) return null;

  async function telecharger(piece) {
    setErreur('');
    setTelechargement(piece._id);

    try {
      const reponse = await fetch(`/api/tickets/${ticketId}/pieces-jointes/${piece._id}`, {
        headers: {
          Authorization: `Bearer ${jetonStocke.lire()}`,
        },
      });

      if (!reponse.ok) {
        throw new Error('Téléchargement impossible ou accès refusé.');
      }

      const contenu = await reponse.blob();
      const url = URL.createObjectURL(contenu);
      const lien = document.createElement('a');
      lien.href = url;
      lien.download = piece.nomOriginal;
      document.body.appendChild(lien);
      lien.click();
      lien.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setErreur(e.message);
    } finally {
      setTelechargement(null);
    }
  }

  return (
    <section aria-label="Pièces jointes du ticket">
      <h2>Pièces jointes</h2>
      <ul className={styles.liste}>
        {piecesJointes.map((piece) => (
          <li className={styles.fichier} key={piece._id}>
            <Paperclip size={16} aria-hidden="true" />
            <Button
              variante="secondaire"
              taille="sm"
              type="button"
              disabled={telechargement !== null}
              onClick={() => telecharger(piece)}
            >
              {telechargement === piece._id
                ? 'Téléchargement…'
                : `Télécharger ${piece.nomOriginal}`}
            </Button>{' '}
            ({(piece.taille / 1024).toFixed(0)} Ko)
          </li>
        ))}
      </ul>
      {erreur && <p role="alert">{erreur}</p>}
    </section>
  );
}
