import { Activity } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { appelerApi } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { Button } from '../composants/Button.jsx';
import { EmptyState, ErrorState, Skeleton } from '../composants/Etats.jsx';
import { EtatServiceBadge } from '../composants/EtatServiceBadge.jsx';
import { FenetreEtatService } from '../composants/FenetreEtatService.jsx';
import { PageHeader } from '../composants/PageHeader.jsx';
import { IconeService } from '../styles/icones.js';
import { LIBELLES_DOMAINE } from '../styles/libelles.js';
import { useEtatServices } from '../tempsReel/useEtatServices.js';
import { formaterDepuisEtat } from '../utils/dates.js';
import styles from './EtatServices.module.css';

// « État des services » (VIGIE-42, docs/ecrans/10-etat-des-services.md, cadrage 9.8) : visible de tous.
// Seuls le GESTIONNAIRE et l'ADMIN ont la colonne d'action ; l'API vérifie de toute façon les droits.
// Les incidents en cours sont les tickets ouverts que l'utilisateur peut voir : un client ne voit que
// les siens, jamais le titre du ticket d'un autre (filtreTicketsVisibles côté serveur).

const ROLES_SUPPORT = ['GESTIONNAIRE', 'ADMIN'];

function sousTitre(lignes) {
  const perturbes = lignes.filter((ligne) => ligne.etat === 'PERTURBE').length;
  const debut =
    perturbes === 0
      ? 'Tous les services sont opérationnels'
      : `${perturbes} ${perturbes > 1 ? 'services perturbés' : 'service perturbé'}`;
  return `${debut} · visible par tous les utilisateurs`;
}

// « depuis 09:40 · Mamadou Koné », « à l’instant · Karim Benali », « depuis le 14 nov. »
function detailEtat(ligne) {
  if (!ligne.depuis) return null;
  const auteur = ligne.par ? ` · ${ligne.par.prenom} ${ligne.par.nom}` : '';
  return `${formaterDepuisEtat(ligne.depuis)}${auteur}`;
}

// « VIG-0027 Coupure VPN · VIG-0024 VPN inaccessible » ; « (isolé) » pour un ticket seul, que le
// support seul peut affirmer (un client ne voit que ses propres tickets) ; « — » sans ticket
function Incidents({ ligne, support }) {
  if (!ligne.nbIncidents) return <span className={styles.aucun}>—</span>;
  const autres = ligne.nbIncidents - ligne.incidents.length;
  return (
    <span>
      {ligne.incidents.map((ticket, index) => (
        <span key={ticket._id}>
          {index > 0 && ' · '}
          <Link className={styles.lienTicket} to={`/tickets/${ticket._id}`}>
            <span className="chiffres">{ticket.reference}</span> {ticket.titre}
          </Link>
        </span>
      ))}
      {support && ligne.nbIncidents === 1 && ' (isolé)'}
      {autres > 0 && ` · + ${autres} ${autres > 1 ? 'autres' : 'autre'}`}
    </span>
  );
}

function Ligne({ ligne, support, surligne, onChanger }) {
  return (
    <tr className={surligne ? styles.surbrillance : undefined}>
      <td>
        <div className={styles.service}>
          <IconeService nom={ligne.nom} size={20} className={styles.icone} />
          <div className={styles.textesService}>
            <span className={styles.nom}>{ligne.nom}</span>
            {/* Dernier message public (perturbation ou rétablissement) */}
            {ligne.message && (
              <span className={styles.message} title={ligne.message}>
                {ligne.message}
              </span>
            )}
          </div>
        </div>
      </td>
      <td className={styles.domaine}>{LIBELLES_DOMAINE[ligne.domaine]}</td>
      <td>
        <div className={styles.etat}>
          <EtatServiceBadge etat={ligne.etat} />
          <span className={`${styles.detail} chiffres`}>{detailEtat(ligne)}</span>
        </div>
      </td>
      <td className={styles.incidents}>
        <Incidents ligne={ligne} support={support} />
      </td>
      {support && (
        <td className={styles.action}>
          <Button variante="secondaire" taille="sm" onClick={() => onChanger(ligne)}>
            {ligne.etat === 'PERTURBE' ? 'Déclarer rétabli' : 'Signaler une perturbation'}
          </Button>
        </td>
      )}
    </tr>
  );
}

function Chargement({ support }) {
  return (
    <div className={styles.carte} aria-busy="true" aria-label="Chargement de l’état des services">
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className={styles.ligneSquelette}>
          <Skeleton largeur={20} hauteur={20} />
          <Skeleton largeur="40%" />
          <Skeleton largeur={110} hauteur={26} />
          <Skeleton largeur="70%" />
          {support && <Skeleton largeur={140} hauteur={32} />}
        </div>
      ))}
    </div>
  );
}

export function EtatServices() {
  const { utilisateur } = useAuth();
  const support = ROLES_SUPPORT.includes(utilisateur.role);
  // Relu aussi quand un ticket est créé ou modifié : la colonne « Incidents en cours » suit
  const { lignes, erreur, recharger, actualiser, changes } = useEtatServices({
    evenementsTickets: true,
  });
  const [fenetre, setFenetre] = useState(null); // ligne du service à changer
  const [message, setMessage] = useState(null);

  async function changerEtat(texte) {
    const etat = fenetre.etat === 'PERTURBE' ? 'OPERATIONNEL' : 'PERTURBE';
    await appelerApi(`/services/${fenetre._id}/etat`, {
      methode: 'PATCH',
      corps: { etat, message: texte },
    });
    setMessage(
      etat === 'PERTURBE'
        ? `${fenetre.nom} : perturbation signalée.`
        : `${fenetre.nom} : service déclaré rétabli.`,
    );
    setFenetre(null);
    actualiser();
  }

  let contenu;
  if (erreur) {
    contenu = (
      <ErrorState
        titre="Impossible de charger l’état des services"
        texte="Le serveur ne répond pas. Réessayez dans un instant."
        onReessayer={recharger}
      />
    );
  } else if (!lignes) {
    contenu = <Chargement support={support} />;
  } else if (!lignes.length) {
    contenu = (
      <EmptyState
        icone={Activity}
        titre="Aucun service à afficher"
        texte="Le catalogue ne contient encore aucun service."
      />
    );
  } else {
    contenu = (
      <div className={styles.carte}>
        <div className={styles.defilement}>
          <table className={styles.tableau}>
            <colgroup>
              <col className={styles.colService} />
              <col className={styles.colDomaine} />
              <col className={styles.colEtat} />
              <col />
              {support && <col className={styles.colAction} />}
            </colgroup>
            <thead>
              <tr>
                <th scope="col">Service</th>
                <th scope="col">Domaine</th>
                <th scope="col">État</th>
                <th scope="col">Incidents en cours</th>
                {support && (
                  <th scope="col">
                    <span className="visuellement-cache">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {lignes.map((ligne) => (
                <Ligne
                  key={ligne._id}
                  ligne={ligne}
                  support={support}
                  surligne={changes.has(ligne._id)}
                  onChanger={(choisie) => {
                    setMessage(null);
                    setFenetre(choisie);
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader />
      <div className={styles.page}>
        <div className={styles.titre}>
          <h1 className="text-display-lg">État des services</h1>
          {lignes?.length > 0 && <p className={styles.sousTitre}>{sousTitre(lignes)}</p>}
        </div>

        {/* Confirmation d'un changement, annoncée au lecteur d'écran */}
        <p className={styles.confirmation} role="status">
          {message}
        </p>

        {contenu}

        {support && lignes?.length > 0 && (
          <p className={styles.note}>
            Le message public s’affiche aux clients qui déclarent un incident sur un service
            perturbé.
          </p>
        )}
      </div>

      {fenetre && (
        <FenetreEtatService
          key={fenetre._id}
          service={fenetre}
          onFermer={() => setFenetre(null)}
          onValider={changerEtat}
        />
      )}
    </>
  );
}
