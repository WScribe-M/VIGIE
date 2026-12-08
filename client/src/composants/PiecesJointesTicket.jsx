import { Paperclip } from 'lucide-react';
import { Button } from './Button.jsx';
import { TRAIT_ICONE } from '../styles/icones.js';
import styles from './PiecesJointesTicket.module.css';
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
    <section className={styles.carte} aria-label="Pièces jointes du ticket">
      <h2 className={`${styles.titre} text-heading-md`}>Pièces jointes · {piecesJointes.length}</h2>
      <ul className={styles.liste}>
        {piecesJointes.map((piece) => (
          <li className={styles.fichier} key={piece._id}>
            <Paperclip size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
            <span className={styles.nom}>
              <Button
                variante="tertiaire"
                taille="sm"
                type="button"
                disabled={telechargement !== null}
                onClick={() => telecharger(piece)}
              >
                {telechargement === piece._id ? 'Téléchargement…' : piece.nomOriginal}
              </Button>
            </span>
            <span className={`${styles.taille} text-body-sm`}>
              {(piece.taille / 1024).toFixed(0)} Ko
            </span>
          </li>
        ))}
      </ul>
      {erreur && (
        <p className={styles.erreur} role="alert">
          {erreur}
        </p>
      )}
    </section>
  );
}
