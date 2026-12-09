import { CircleAlert, Send } from 'lucide-react';
import { useId, useState } from 'react';
import { TRAIT_ICONE } from '../styles/icones.js';
import { IconButton } from './Button.jsx';
import { CommentBubble } from './CommentBubble.jsx';
import styles from './EchangesTicket.module.css';
import { HistoriqueTicket } from './HistoriqueTicket.jsx';
import { elementsHistorique } from './historiqueElements.jsx';
import { Tabs } from './Tabs.jsx';
import { TypingIndicator } from './TypingIndicator.jsx';

// Carte à onglets de la fiche ticket (VIGIE-52) : « Échanges · Historique » pour le demandeur
// (fiche 05), « Commentaires · Historique » pour le support (fiche 06). Le fil reprend les
// commentaires de GET /api/tickets/:id (VIGIE-29), l'historique ceux de VIGIE-9. Les notes internes
// (VIGIE-47) n'arrivent jamais à un client : l'API les retire, ce composant ne filtre rien.

// Même limite que le serveur (ticketInteractionService)
const COMMENTAIRE_MAX = 2000;

// Texte du champ de réponse du support : « Répondre à Awa Diallo et aux 8 personnes concernées… »,
// sans la fin quand personne d'autre ne suit le ticket
function invitationSupport(demandeur, nbSuiveurs) {
  const nom = demandeur ? `${demandeur.prenom} ${demandeur.nom}` : 'le demandeur';
  if (!nbSuiveurs) return `Répondre à ${nom}…`;
  if (nbSuiveurs === 1) return `Répondre à ${nom} et à 1 personne concernée…`;
  return `Répondre à ${nom} et aux ${nbSuiveurs} personnes concernées…`;
}

/**
 * @param ticket       fiche renvoyée par l'API (commentaires, historique, demandeur, nbSuiveurs)
 * @param utilisateurId identifiant de l'utilisateur connecté : ses messages sont « Vous »
 * @param support      vue Gestionnaire (fiche 06) plutôt que Client (fiche 05)
 * @param peutRepondre false pour le Lecteur, qui consulte seulement (pas de champ de réponse)
 * @param onEnvoyer    appelé avec le texte et la case « Note interne » (true / false) ; renvoie true
 *                     si l'API l'a enregistré
 * @param envoiEnCours un envoi est en cours : le bouton est désactivé
 * @param erreur       message d'erreur de l'envoi, affiché sous le champ
 * @param nouveaux     identifiants des commentaires arrivés en direct, mis en surbrillance
 * @param maintenant   date de référence pour l'heure des messages (page /styleguide)
 * @param ecrivent     personnes en train d'écrire ({ _id, prenom, nom }), VIGIE-13
 * @param onSaisie     appelé à chaque frappe avec { texte, interne } (signal « en train d'écrire »)
 */
export function EchangesTicket({
  ticket,
  utilisateurId,
  support = false,
  peutRepondre = true,
  onEnvoyer,
  envoiEnCours = false,
  erreur,
  nouveaux,
  maintenant,
  ecrivent = [],
  onSaisie,
}) {
  const [onglet, setOnglet] = useState('echanges');
  const [texte, setTexte] = useState('');
  // Case « Note interne » (VIGIE-47). Elle reste cochée après l'envoi : enchaîner deux notes ne
  // risque pas de publier la seconde au demandeur par oubli de recocher la case.
  const [interne, setInterne] = useState(false);
  const idChamp = useId();
  const idErreur = useId();
  // Seul le support écrit des notes internes (le serveur le vérifie aussi) ; le Lecteur ne répond pas
  const proposerNote = support && peutRepondre;
  const commentaires = ticket.commentaires ?? [];

  const onglets = [
    {
      valeur: 'echanges',
      libelle: support ? 'Commentaires' : 'Échanges',
      compteur: commentaires.length,
    },
    {
      valeur: 'historique',
      libelle: 'Historique',
      // Fiche 06 : compteur sur les deux onglets ; fiche 05 : seulement sur « Échanges »
      compteur: support
        ? elementsHistorique(ticket.historique, ticket.demandeur).length
        : undefined,
    },
  ];

  async function envoyer(event) {
    event.preventDefault();
    const message = texte.trim();
    if (!message || envoiEnCours) return;
    if (await onEnvoyer(message, proposerNote && interne)) setTexte('');
  }

  // Signal « en train d'écrire » (VIGIE-13) : la fiche le relaie, ce composant ne connaît pas le socket
  function saisir(nouveauTexte, nouvelleNote) {
    setTexte(nouveauTexte);
    onSaisie?.({ texte: nouveauTexte, interne: proposerNote && nouvelleNote });
  }

  const invitation = support
    ? invitationSupport(ticket.demandeur, ticket.nbSuiveurs)
    : 'Écrire un message au support…';

  return (
    <div className={styles.carte}>
      <Tabs libelle="Échanges et historique" onglets={onglets} valeur={onglet} onChange={setOnglet}>
        {onglet === 'historique' ? (
          <div className={styles.panneau}>
            <HistoriqueTicket historique={ticket.historique} demandeur={ticket.demandeur} />
          </div>
        ) : (
          <div className={styles.panneau}>
            {/* Vide : le fil n'affiche que le champ de réponse (fiches 05 et 06) */}
            {commentaires.length > 0 && (
              <div className={styles.fil}>
                {commentaires.map((commentaire) => (
                  <CommentBubble
                    key={commentaire._id}
                    auteur={commentaire.auteur}
                    date={commentaire.date}
                    texte={commentaire.texte}
                    envoye={commentaire.auteur?._id === utilisateurId}
                    interne={commentaire.interne}
                    surbrillance={nouveaux?.has(commentaire._id)}
                    maintenant={maintenant}
                  />
                ))}
              </div>
            )}
            {/* Sous le dernier message (fiches 05 / 06). Le texte est annoncé par une région
                visuellement cachée : hors du flux, elle n'ajoute pas d'écart vide au fil */}
            {ecrivent.map((auteur) => (
              <TypingIndicator key={auteur._id} auteur={auteur} />
            ))}
            <p className="visuellement-cache" aria-live="polite">
              {ecrivent
                .map((auteur) => `${auteur.prenom} ${auteur.nom} est en train d’écrire…`)
                .join(' ')}
            </p>
            {!commentaires.length && !peutRepondre && (
              <p className={styles.aucun}>Aucun commentaire pour le moment.</p>
            )}

            {peutRepondre && (
              <form onSubmit={envoyer} className={styles.formulaire}>
                <label htmlFor={idChamp} className="visuellement-cache">
                  Votre message
                </label>
                <div className={`${styles.champ} ${erreur ? styles.champErreur : ''}`}>
                  <textarea
                    id={idChamp}
                    rows={1}
                    maxLength={COMMENTAIRE_MAX}
                    value={texte}
                    onChange={(event) => saisir(event.target.value, interne)}
                    placeholder={invitation}
                    aria-invalid={Boolean(erreur)}
                    aria-describedby={erreur ? idErreur : undefined}
                  />
                  <IconButton
                    type="submit"
                    icone={Send}
                    libelle="Envoyer le message"
                    className={styles.envoyer}
                    // Toujours Pétrole, comme sur les captures : un envoi vide ne fait rien
                    disabled={envoiEnCours}
                    aria-busy={envoiEnCours}
                  />
                </div>
                {erreur && (
                  <p id={idErreur} className={styles.erreur} role="alert">
                    <CircleAlert size={14} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
                    {erreur}
                  </p>
                )}
                {/* Fiche 06 : case sous le champ, support seulement (VIGIE-47) */}
                {proposerNote && (
                  <label className={styles.noteInterne}>
                    <input
                      type="checkbox"
                      checked={interne}
                      onChange={(event) => {
                        setInterne(event.target.checked);
                        saisir(texte, event.target.checked);
                      }}
                    />
                    Note interne (invisible des demandeurs)
                  </label>
                )}
              </form>
            )}
          </div>
        )}
      </Tabs>
    </div>
  );
}
