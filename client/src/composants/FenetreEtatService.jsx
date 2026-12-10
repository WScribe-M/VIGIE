import { useState } from 'react';
import { Button } from './Button.jsx';
import { TextArea } from './Champs.jsx';
import { Modal } from './Modal.jsx';
import styles from './FenetreEtatService.module.css';

// Fenêtre « Signaler une perturbation » / « Déclarer rétabli » (VIGIE-42, fiche 10) : changer l'état
// d'un service demande toujours un message public. L'API vérifie aussi le message, les droits
// (GESTIONNAIRE, ADMIN) et répond 409 si un collègue a fait le même changement entre-temps.

const MESSAGE_MAX = 500;

/**
 * @param service   ligne de GET /services/etat : { nom, etat }
 * @param onValider (message) => promesse ; rejetée avec le message de l'API
 */
export function FenetreEtatService({ service, onFermer, onValider }) {
  const signaler = service.etat !== 'PERTURBE';
  const [message, setMessage] = useState('');
  const [envoye, setEnvoye] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState(null);

  async function valider(event) {
    event.preventDefault();
    setEnvoye(true);
    if (!message.trim()) return;
    setEnCours(true);
    setErreur(null);
    try {
      await onValider(message.trim());
    } catch (err) {
      setErreur(err.message);
      setEnCours(false);
    }
  }

  return (
    <Modal
      ouverte
      titre={
        signaler ? `Signaler une perturbation : ${service.nom}` : `Déclarer ${service.nom} rétabli`
      }
      onFermer={onFermer}
    >
      <form className={styles.formulaire} onSubmit={valider} noValidate>
        <TextArea
          libelle="Message public"
          obligatoire
          maxLength={MESSAGE_MAX}
          compteur={{ valeur: message.length, max: MESSAGE_MAX }}
          aide={
            signaler
              ? 'Visible par tous les utilisateurs, et affiché aux clients qui déclarent un incident sur ce service.'
              : 'Visible par tous les utilisateurs.'
          }
          placeholder={
            signaler
              ? 'Ce qui ne fonctionne pas, ce que fait le support…'
              : 'Ce qui a été fait, que faire si le problème continue…'
          }
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          erreur={envoye && !message.trim() && 'Écrivez le message public.'}
        />
        {erreur && (
          <p className={styles.erreur} role="alert">
            {erreur}
          </p>
        )}
        <div className={styles.pied}>
          <Button variante="secondaire" onClick={onFermer}>
            Annuler
          </Button>
          <Button type="submit" chargement={enCours && 'Enregistrement…'}>
            {signaler ? 'Signaler la perturbation' : 'Déclarer rétabli'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
