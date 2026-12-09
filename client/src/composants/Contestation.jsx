import { CircleAlert, RotateCcw, Star } from 'lucide-react';
import { useId, useState } from 'react';
import { TRAIT_ICONE } from '../styles/icones.js';
import { formaterJourMois } from '../utils/dates.js';
import { Button } from './Button.jsx';
import { TextArea } from './Champs.jsx';
import styles from './Contestation.module.css';

// Contestation d'un ticket terminé par son demandeur (VIGIE-30) : fiche 05, variante « Terminé », et
// parcours 3. Note de satisfaction de 1 à 5, facultative (VIGIE-25), entre le message et les boutons.

// Mêmes règles que le serveur (statutService), vérifiées ici pour répondre tout de suite ; le
// serveur reste celui qui décide
export const MOTIF_MIN = 10;
const MOTIF_MAX = 500;
const ICONE = { strokeWidth: TRAIT_ICONE, 'aria-hidden': true };

const nomComplet = (personne) => (personne ? `${personne.prenom} ${personne.nom}` : '');

const NOTES = [1, 2, 3, 4, 5];

/**
 * « Votre satisfaction » (VIGIE-25) : 5 étoiles en boutons. Un clic enregistre la note ; tant que le
 * demandeur reste sur la fiche, un autre clic la corrige (le serveur l'accepte 10 minutes). En
 * revenant plus tard, les étoiles sont figées et affichent la note (décisions du 09/12).
 * Des boutons plutôt que des boutons radio : avec des radios, chaque flèche du clavier
 * enregistrerait une note. Ici, Tab passe d'une étoile à l'autre et Entrée ou Espace valide.
 * @param note    note enregistrée (1 à 5), absente si le demandeur n'a pas encore noté
 * @param onNoter (note) => Promise<boolean> : appelle l'API ; absent quand on ne peut plus noter
 * @param enCours vrai pendant l'appel : les étoiles sont désactivées
 * @param erreur  message d'erreur renvoyé par l'API
 */
function NoteSatisfaction({ note, onNoter, enCours, erreur }) {
  // Identifiant unique : le styleguide affiche plusieurs cartes sur la même page
  const idTitre = useId();
  // Pleine jusqu'à la note ; la note est aussi écrite (« 4/5 ») et annoncée, pour ne pas porter
  // l'information par la seule couleur
  const classe = (valeur) => `${styles.etoile} ${note >= valeur ? styles.etoilePleine : ''}`;
  return (
    <div className={styles.satisfaction}>
      <p id={idTitre} className={styles.libelleSatisfaction}>
        Votre satisfaction
      </p>
      <div className={styles.rangeeEtoiles}>
        {onNoter ? (
          <div role="group" aria-labelledby={idTitre} aria-busy={enCours || undefined}>
            {NOTES.map((valeur) => (
              <button
                key={valeur}
                type="button"
                className={classe(valeur)}
                aria-label={`${valeur} sur 5`}
                aria-pressed={note === valeur}
                disabled={enCours}
                onClick={() => onNoter(valeur)}
              >
                <Star size={20} {...ICONE} />
              </button>
            ))}
          </div>
        ) : (
          // Note déjà donnée : simple affichage, lu par le texte « Votre note : 4 sur 5 »
          <div className={styles.etoiles} aria-hidden="true">
            {NOTES.map((valeur) => (
              <span key={valeur} className={`${classe(valeur)} ${styles.etoileFigee}`}>
                <Star size={20} {...ICONE} />
              </span>
            ))}
          </div>
        )}
        {/* ⚠ « 4/5 · Satisfaite » de la maquette → « 4/5 » : formulation neutre (décision 9.11) */}
        {note != null && (
          <p className={styles.note} role="status">
            <span aria-hidden="true">{note}/5</span>
            <span className={styles.lecteurEcran}>Votre note : {note} sur 5</span>
          </p>
        )}
      </div>
      {erreur && (
        <p className={styles.erreur} role="alert">
          <CircleAlert size={14} {...ICONE} />
          {erreur}
        </p>
      )}
    </div>
  );
}

/**
 * Carte « Le problème est-il résolu ? » d'un ticket terminé, vue par son demandeur.
 * @param ticket    fiche renvoyée par GET /api/tickets/:id (contestation, resolution, satisfaction)
 * @param onRouvrir (motif) => Promise<boolean> : appelle l'API, vrai si le ticket a été rouvert
 * @param enCours   vrai pendant la réouverture
 * @param onNoter   (note) => Promise<boolean> : enregistre la note de satisfaction (VIGIE-25)
 * @param notation  vrai pendant l'enregistrement de la note
 * @param erreur    message d'erreur renvoyé par l'API
 */
export function CarteContestation({ ticket, onRouvrir, enCours, onNoter, notation, erreur }) {
  const [ouverte, setOuverte] = useState(false);
  const [motif, setMotif] = useState('');
  const [erreurMotif, setErreurMotif] = useState(null);
  // La fiche n'a qu'un message d'erreur : on l'affiche sous l'action qui vient d'échouer
  const [derniereAction, setDerniereAction] = useState(null); // 'note' | 'contestation'
  // Note donnée sur cette page : elle reste corrigeable tant qu'on ne quitte pas la fiche. Si le
  // serveur refuse une correction (plus de 10 minutes), les étoiles se figent.
  const [noteeIci, setNoteeIci] = useState(false);

  async function noter(valeur) {
    setDerniereAction('note');
    const correction = ticket.satisfaction != null;
    const enregistree = await onNoter(valeur);
    if (enregistree) setNoteeIci(true);
    else if (correction) setNoteeIci(false);
    return enregistree;
  }
  const etoilesCliquables = ticket.notationPossible || noteeIci;

  const { possible, jusquau } = ticket.contestation ?? {};
  const auteur = nomComplet(ticket.resolution?.auteur) || 'Le support';
  const solution = ticket.resolution?.solution;

  async function confirmer(event) {
    event.preventDefault();
    const propre = motif.trim();
    if (!propre) return setErreurMotif('Le motif est obligatoire pour rouvrir le ticket.');
    if (propre.length < MOTIF_MIN) {
      return setErreurMotif(
        `Indiquez ce qui ne fonctionne toujours pas (${MOTIF_MIN} caractères minimum).`,
      );
    }
    setErreurMotif(null);
    setDerniereAction('contestation');
    await onRouvrir(propre);
  }

  function annuler() {
    setOuverte(false);
    setMotif('');
    setErreurMotif(null);
  }

  return (
    <section className={styles.carte} aria-labelledby="titre-contestation">
      <h2 id="titre-contestation" className={styles.titre}>
        Le problème est-il résolu ?
      </h2>
      <p className={styles.message}>
        {solution ? `${auteur} a clos le ticket : « ${solution} »` : `${auteur} a clos le ticket.`}{' '}
        {possible
          ? `Vous pouvez contester jusqu’au ${formaterJourMois(jusquau)}.`
          : // Le délai de 15 jours est passé : le ticket n'est pas verrouillé, mais le client
            // crée un nouveau ticket (cadrage 3.1)
            'Le délai de contestation est dépassé : si le problème revient, créez un nouveau ticket.'}
      </p>

      {/* Facultative (cadrage 3.4) : étoiles proposées tant que le serveur l'autorise
          (notationPossible : pas encore noté, semaine qui suit la clôture) ou après une note donnée
          sur cette page (correction) ; en revenant plus tard, la note reste affichée, figée */}
      {onNoter && (etoilesCliquables || ticket.satisfaction != null) && (
        <NoteSatisfaction
          note={ticket.satisfaction}
          onNoter={etoilesCliquables ? noter : null}
          enCours={notation}
          erreur={derniereAction === 'note' ? erreur : null}
        />
      )}

      {possible && !ouverte && (
        <div className={styles.actions}>
          <Button variante="secondaire" onClick={() => setOuverte(true)}>
            Contester
          </Button>
        </div>
      )}

      {possible && ouverte && (
        <form className={styles.formulaire} onSubmit={confirmer} noValidate>
          <TextArea
            libelle="Motif de la contestation"
            obligatoire
            maxLength={MOTIF_MAX}
            placeholder="Que se passe-t-il encore ?"
            value={motif}
            onChange={(event) => {
              setMotif(event.target.value);
              setErreurMotif(null);
            }}
            erreur={erreurMotif ?? (derniereAction === 'contestation' ? erreur : null)}
            autoFocus
          />
          <div className={styles.actions}>
            <Button variante="secondaire" onClick={annuler} disabled={enCours}>
              Annuler
            </Button>
            <Button type="submit" chargement={enCours && 'Réouverture…'}>
              Rouvrir le ticket
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

/**
 * Encart affiché au demandeur juste après sa contestation (parcours 3, étape 4).
 * @param technicien technicien du ticket ({ prenom, nom }), prévenu par le serveur
 */
export function EncartRouvert({ technicien }) {
  const qui = nomComplet(technicien) || 'Le technicien';
  return (
    <p className={styles.rouvert} role="status">
      <RotateCcw size={20} {...ICONE} />
      <span>
        <strong>Ticket rouvert.</strong> {qui} est prévenu et le délai repart. Votre motif a été
        ajouté aux échanges.
      </span>
    </p>
  );
}
