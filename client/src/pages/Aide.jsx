import { ChevronDown, CircleQuestionMark, Search } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext.jsx';
import { Button } from '../composants/Button.jsx';
import { TextField } from '../composants/Champs.jsx';
import { EmptyState } from '../composants/Etats.jsx';
import { PageHeader } from '../composants/PageHeader.jsx';
import { filtrerFaq } from '../contenu/faq.js';
import { IconeService, TRAIT_ICONE } from '../styles/icones.js';
import styles from './Aide.module.css';

// « Aide » : FAQ statique, visible de tous les rôles (docs/ecrans/15-aide.md). Le contenu vient de
// contenu/faq.js : aucun appel à l'API, donc ni chargement, ni erreur, ni temps réel.
// Seuls ceux qui peuvent créer un ticket (routes de App.jsx) voient le bouton « Créer un ticket ».
const ROLES_QUI_CREENT = ['CLIENT', 'GESTIONNAIRE', 'ADMIN'];

export function Aide() {
  const navigate = useNavigate();
  const { utilisateur } = useAuth();
  const [recherche, setRecherche] = useState('');
  const groupes = filtrerFaq(recherche);
  const peutCreer = ROLES_QUI_CREENT.includes(utilisateur.role);
  const nombre = groupes.reduce((total, groupe) => total + groupe.questions.length, 0);

  const boutonCreer = peutCreer && (
    <Button onClick={() => navigate('/tickets/nouveau')}>Créer un ticket</Button>
  );

  return (
    <>
      <PageHeader />
      <div className={styles.page}>
        <div className={styles.titre}>
          <h1 className="text-display-lg">Aide</h1>
          <p className={styles.sousTitre}>
            Les réponses aux questions les plus courantes, avant de créer un ticket.
          </p>
        </div>

        <div className={styles.recherche}>
          <TextField
            libelle="Rechercher une question"
            type="search"
            value={recherche}
            onChange={(event) => setRecherche(event.target.value)}
            placeholder="Imprimante, VPN, mot de passe…"
            autoComplete="off"
          />
          {/* Annonce du nombre de résultats aux lecteurs d'écran, sans bouger le focus */}
          <p className="visuellement-cache" role="status">
            {recherche.trim() ? `${nombre} résultat${nombre > 1 ? 's' : ''}` : ''}
          </p>
        </div>

        {groupes.length === 0 ? (
          <EmptyState
            icone={Search}
            titre="Aucune réponse ne correspond"
            texte="Essayez un autre mot, ou créez un ticket : le support vous répondra."
            action={
              <Button variante="secondaire" onClick={() => setRecherche('')}>
                Effacer la recherche
              </Button>
            }
          />
        ) : (
          groupes.map((groupe) => (
            <section
              key={groupe.cle}
              className={styles.carte}
              aria-labelledby={`faq-${groupe.cle}`}
            >
              <h2 id={`faq-${groupe.cle}`} className={`text-heading-md ${styles.titreGroupe}`}>
                {groupe.service ? (
                  <IconeService nom={groupe.service} size={20} />
                ) : (
                  <CircleQuestionMark size={20} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
                )}
                {groupe.titre}
              </h2>
              <div>
                {groupe.questions.map((q) => (
                  <details key={q.question} className={styles.question}>
                    <summary>
                      <span>{q.question}</span>
                      <ChevronDown
                        className={styles.chevron}
                        size={16}
                        strokeWidth={TRAIT_ICONE}
                        aria-hidden="true"
                      />
                    </summary>
                    <div className={styles.reponse}>
                      {q.reponse.map((paragraphe) => (
                        <p key={paragraphe}>{paragraphe}</p>
                      ))}
                    </div>
                  </details>
                ))}
              </div>
            </section>
          ))
        )}

        {boutonCreer && groupes.length > 0 && (
          <div className={styles.pied}>
            <p>Vous n’avez pas trouvé votre réponse ?</p>
            {boutonCreer}
          </div>
        )}
      </div>
    </>
  );
}
