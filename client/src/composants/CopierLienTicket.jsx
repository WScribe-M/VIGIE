import { Check, Link as LinkIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { IconButton } from './Button.jsx';
import { construireLienTicket, estRaccourciCopie } from '../utils/lienTicket.js';
import styles from './CopierLienTicket.module.css';

// VIGIE-51 : bouton partagé par les vues Client et Support, sans changement des droits API.
export function CopierLienTicket({ ticketId, raccourci = true }) {
  const lien = construireLienTicket(window.location.origin, ticketId);
  const [etat, setEtat] = useState('repos'); // repos | succes | erreur
  const [tentative, setTentative] = useState(0);
  const champManuel = useRef(null);

  const copier = useCallback(async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Presse-papiers indisponible');
      await navigator.clipboard.writeText(lien);
      setEtat('succes');
      setTentative((n) => n + 1);
    } catch {
      // Certains navigateurs ou contextes HTTP interdisent l'accès au presse-papiers.
      setEtat('erreur');
    }
  }, [lien]);

  useEffect(() => {
    if (etat !== 'succes') return;
    const minuteur = window.setTimeout(() => setEtat('repos'), 2000);
    return () => window.clearTimeout(minuteur);
  }, [etat, tentative]);

  useEffect(() => {
    if (etat === 'erreur') {
      champManuel.current?.focus();
      champManuel.current?.select();
    }
  }, [etat]);

  useEffect(() => {
    if (!raccourci) return;
    function touche(event) {
      if (!estRaccourciCopie(event)) return;
      event.preventDefault();
      void copier();
    }
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, [copier, raccourci]);

  const libelle = etat === 'succes' ? 'Lien copié' : 'Copier le lien du ticket';
  return (
    <span className={styles.conteneur}>
      <IconButton
        icone={etat === 'succes' ? Check : LinkIcon}
        libelle={libelle}
        title={raccourci ? 'Copier le lien du ticket (Alt + Maj + L)' : libelle}
        onClick={() => void copier()}
        className={styles.bouton}
      />
      <span className={styles.retour} aria-live="polite" aria-atomic="true">
        {etat === 'succes' && 'Lien copié'}
      </span>
      {etat === 'erreur' && (
        <span className={styles.secours}>
          <span role="alert">
            Impossible de copier automatiquement le lien. Copiez l’adresse ci-dessous.
          </span>
          <input
            ref={champManuel}
            aria-label="Lien du ticket à copier manuellement"
            readOnly
            value={lien}
            onFocus={(event) => event.currentTarget.select()}
          />
        </span>
      )}
    </span>
  );
}
