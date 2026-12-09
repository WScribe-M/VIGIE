import { Paperclip } from 'lucide-react';
import { Button } from './Button.jsx';
import { Skeleton } from './Etats.jsx';
import { Modal } from './Modal.jsx';
import { TRAIT_ICONE } from '../styles/icones.js';
import styles from './PiecesJointesTicket.module.css';
import { useEffect, useState } from 'react';
import { ErreurApi, telechargerFichier } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { formaterTaille } from '../utils/fichiers.js';

// Aperçu (VIGIE-53) : une image s'affiche dans une fenêtre, un PDF dans un nouvel onglet,
// les autres types se téléchargent. Pas de SVG ni de HTML parmi les types autorisés (cadrage 9.4).
const IMAGES = ['image/png', 'image/jpeg'];
const PDF = 'application/pdf';

function enregistrer(contenu, nom) {
  const url = URL.createObjectURL(contenu);
  const lien = document.createElement('a');
  lien.href = url;
  lien.download = nom;
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PiecesJointesTicket({ ticketId, piecesJointes = [] }) {
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(null);
  // Image affichée : { piece, url, erreur } ; url nulle pendant le chargement (squelette)
  const [apercu, setApercu] = useState(null);
  const { deconnexion } = useAuth();

  // L'adresse de l'image est libérée quand la fenêtre se ferme ou change d'image
  const urlApercu = apercu?.url;
  useEffect(() => {
    if (!urlApercu) return undefined;
    return () => URL.revokeObjectURL(urlApercu);
  }, [urlApercu]);

  if (!piecesJointes.length) return null;

  const chemin = (piece) => `/tickets/${ticketId}/pieces-jointes/${piece._id}`;

  // Session expirée ou compte désactivé : retour à la connexion, comme au renouvellement du jeton
  function gererErreur(e, afficher) {
    if (e instanceof ErreurApi && e.status === 401) {
      deconnexion();
      return;
    }
    afficher(e.message);
  }

  async function telecharger(piece) {
    setErreur('');
    setEnCours(piece._id);
    try {
      enregistrer(await telechargerFichier(chemin(piece)), piece.nomOriginal);
    } catch (e) {
      gererErreur(e, setErreur);
    } finally {
      setEnCours(null);
    }
  }

  async function afficherImage(piece) {
    setErreur('');
    setApercu({ piece, url: null, erreur: '' });
    try {
      const contenu = await telechargerFichier(chemin(piece));
      const url = URL.createObjectURL(contenu);
      // La fenêtre a pu être fermée (ou une autre image ouverte) pendant le chargement
      setApercu((actuel) => {
        if (actuel?.piece._id !== piece._id) {
          URL.revokeObjectURL(url);
          return actuel;
        }
        return { ...actuel, url };
      });
    } catch (e) {
      gererErreur(e, (message) =>
        setApercu((actuel) =>
          actuel?.piece._id === piece._id ? { ...actuel, erreur: message } : actuel,
        ),
      );
    }
  }

  async function ouvrirPdf(piece) {
    setErreur('');
    // L'onglet s'ouvre tout de suite, pendant le clic : ouvert après le chargement, il serait
    // bloqué comme une fenêtre surgissante
    const onglet = window.open('', '_blank');
    setEnCours(piece._id);
    try {
      const contenu = await telechargerFichier(chemin(piece));
      // Type imposé : l'onglet a la même origine que VIGIE, il ne doit jamais interpréter de HTML
      const pdf = new Blob([contenu], { type: PDF });
      if (onglet) {
        const url = URL.createObjectURL(pdf);
        onglet.location.href = url;
        // Gardée une minute : la visionneuse du navigateur en a besoin pour charger le fichier
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else {
        enregistrer(pdf, piece.nomOriginal);
      }
    } catch (e) {
      onglet?.close();
      gererErreur(e, setErreur);
    } finally {
      setEnCours(null);
    }
  }

  function ouvrir(piece) {
    if (IMAGES.includes(piece.typeMime)) return afficherImage(piece);
    if (piece.typeMime === PDF) return ouvrirPdf(piece);
    return telecharger(piece);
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
                disabled={enCours !== null}
                onClick={() => ouvrir(piece)}
              >
                {enCours === piece._id ? 'Ouverture…' : piece.nomOriginal}
              </Button>
            </span>
            <span className={`${styles.taille} text-body-sm`}>{formaterTaille(piece.taille)}</span>
          </li>
        ))}
      </ul>
      {erreur && (
        <p className={styles.erreur} role="alert">
          {erreur}
        </p>
      )}

      <Modal
        ouverte={apercu !== null}
        titre={apercu?.piece.nomOriginal}
        onFermer={() => setApercu(null)}
        large
        actions={
          apercu && (
            <>
              <Button variante="secondaire" onClick={() => setApercu(null)}>
                Fermer
              </Button>
              <Button
                chargement={enCours === apercu.piece._id && 'Téléchargement…'}
                onClick={() => telecharger(apercu.piece)}
              >
                Télécharger
              </Button>
            </>
          )
        }
      >
        {apercu?.erreur && (
          <p className={styles.erreur} role="alert">
            {apercu.erreur}
          </p>
        )}
        {apercu && !apercu.erreur && !apercu.url && <Skeleton hauteur={360} />}
        {apercu?.url && (
          <img className={styles.image} src={apercu.url} alt={apercu.piece.nomOriginal} />
        )}
      </Modal>
    </section>
  );
}
