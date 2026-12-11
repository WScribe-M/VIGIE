import {
  ChevronRight,
  CircleCheck,
  Inbox,
  LoaderCircle,
  MessageCircleQuestion,
  Plus,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { appelerApi } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { Button } from '../composants/Button.jsx';
import { CarteEtatServices } from '../composants/CarteEtatServices.jsx';
import { EmptyState, ErrorState, Skeleton } from '../composants/Etats.jsx';
import { PageHeader } from '../composants/PageHeader.jsx';
import { StatusBadge } from '../composants/StatusBadge.jsx';
import { Tabs } from '../composants/Tabs.jsx';
import { IconeService, TRAIT_ICONE } from '../styles/icones.js';
import { socket } from '../tempsReel/socket.js';
import {
  formaterDepuisJours,
  formaterHeureOuJour,
  formaterJourCourt,
  formaterJourMois,
  formaterJourRelatif,
} from '../utils/dates.js';
import styles from './MesDemandes.module.css';

// « Mes demandes » (VIGIE-18) : accueil du CLIENT, docs/ecrans/02-mes-demandes.md.
// Cartes de synthèse, tickets récents, tickets suivis, mis à jour en direct (room user:<id>).
// Pas de colonne « État des services » tant que VIGIE-42 n'est pas livrée (fiche 02, ⚠).

const ICONE = { strokeWidth: TRAIT_ICONE, 'aria-hidden': true };
const nomComplet = (personne) => (personne ? `${personne.prenom} ${personne.nom}` : '');

// Méta d'un de mes tickets : ce que j'attends, ou ce qu'on attend de moi (fiche 02, textes exacts)
function metaDemande(ticket) {
  const debut = [ticket.reference];
  const technicien = nomComplet(ticket.technicien);
  switch (ticket.statut) {
    case 'NOUVEAU':
    case 'EN_COURS':
      if (technicien) debut.push(technicien);
      return [...debut, `résolution prévue ${formaterJourRelatif(ticket.echeanceSla)}`];
    case 'EN_ATTENTE_DEMANDEUR':
      if (technicien) debut.push(technicien);
      return [
        ...debut,
        `votre réponse est attendue depuis ${formaterJourRelatif(ticket.dateStatut)}`,
      ];
    case 'TERMINE': {
      const resolu = `résolu le ${formaterJourCourt(ticket.dateCloture)}`;
      return ticket.contestation?.possible
        ? [
            ...debut,
            resolu,
            `à confirmer avant le ${formaterJourMois(ticket.contestation.jusquau)}`,
          ]
        : [...debut, resolu];
    }
    default:
      return [...debut, `abandonné le ${formaterJourCourt(ticket.dateStatut)}`];
  }
}

// Une ligne : toute la ligne est cliquable. `surligne` : modifiée en direct (surbrillance 1,5 s)
function LigneTicket({ ticket, suivi, surligne }) {
  return (
    <li className={surligne ? styles.surbrillance : undefined}>
      <Link to={`/tickets/${ticket._id}`} className={styles.ligne}>
        <IconeService nom={ticket.service?.nom} className={styles.icone} size={20} />
        <span className={styles.textes}>
          <span className={styles.titre} title={ticket.titre}>
            {ticket.titre}
          </span>
          <span className={`${styles.meta} chiffres`}>
            {suivi ? (
              <>
                {ticket.reference} · signalé par {nomComplet(ticket.demandeur)} ·{' '}
                <Users size={14} {...ICONE} className={styles.iconeConcernes} />
                <span className="visuellement-cache">personnes concernées : </span>
                {ticket.concernes}
              </>
            ) : (
              metaDemande(ticket).join(' · ')
            )}
          </span>
        </span>
        <StatusBadge statut={ticket.statut} taille={26} />
        <ChevronRight className={styles.chevron} size={16} {...ICONE} />
      </Link>
    </li>
  );
}

// Carte de synthèse : libellé dans la couleur du statut, chiffre, puis les titres concernés
function CarteSynthese({ icone: Icone, libelle, couleur, carte, complement }) {
  const detail = [...carte.titres, complement].filter(Boolean).join(' · ');
  return (
    <section className={styles.synthese} aria-label={libelle}>
      <h2 className={`${styles.libelleSynthese} ${couleur}`}>
        <Icone size={18} {...ICONE} />
        {libelle}
      </h2>
      <p className="text-numeric-xl chiffres">{carte.nombre}</p>
      <p className={styles.detail} title={detail}>
        {detail}
      </p>
    </section>
  );
}

// Phrase d'accueil (fiche 02) : « Votre VPN est entre de bonnes mains : Mamadou Koné s’en occupe
// depuis 11:02. » Le service « Autre / je ne sais pas » ne se dit pas : « Votre demande ».
function phraseAccueil(priseEnCharge) {
  if (!priseEnCharge) return null;
  const { service, technicien, depuis } = priseEnCharge;
  const objet = !service || service.startsWith('Autre') ? 'demande' : service;
  return `Votre ${objet} est entre de bonnes mains : ${nomComplet(technicien)} s’en occupe depuis ${formaterHeureOuJour(depuis)}.`;
}

function Chargement() {
  return (
    <div className={styles.contenu} aria-busy="true" aria-label="Chargement de vos demandes">
      <div className={styles.cartes}>
        {[1, 2, 3].map((n) => (
          <div key={n} className={styles.synthese}>
            <Skeleton largeur={90} hauteur={14} />
            <Skeleton largeur={52} hauteur={28} />
          </div>
        ))}
      </div>
      <div className={styles.carte}>
        {[1, 2, 3].map((n) => (
          <div key={n} className={styles.ligneSquelette}>
            <Skeleton largeur={20} hauteur={20} />
            <span className={styles.textes}>
              <Skeleton largeur="60%" />
              <Skeleton largeur="40%" hauteur={12} />
            </span>
            <Skeleton largeur={80} hauteur={26} rond />
          </div>
        ))}
      </div>
    </div>
  );
}

export function MesDemandes() {
  const navigate = useNavigate();
  const { utilisateur } = useAuth();
  const [donnees, setDonnees] = useState(null); // null : chargement
  const [erreur, setErreur] = useState(false);
  // Dernier ticket modifié en direct ; `n` relance l'animation à chaque événement
  const [surligne, setSurligne] = useState({ id: null, n: 0 });
  // Onglet de la colonne de gauche (« recents » ou « suivis ») et dernier événement en direct dont
  // l'utilisateur a déjà pris connaissance : sert au point de nouveauté sur l'onglet qu'il ne regarde pas
  const [onglet, setOnglet] = useState('recents');
  const [evenementVu, setEvenementVu] = useState(0);

  // Les états ne changent que dans la réponse de l'API, jamais directement dans l'effet
  const charger = useCallback(() => {
    appelerApi('/tickets/mes-demandes')
      .then((reponse) => {
        setDonnees(reponse);
        setErreur(false);
      })
      .catch(() => setErreur(true));
  }, []);
  useEffect(() => {
    charger();
  }, [charger]);

  // Temps réel : le serveur émet dans ma room user:<id> la création d'un de mes tickets
  // (ticket:cree), toute modification d'un ticket que je vois (ticket:modifie) et un nouveau
  // suiveur (suiveur:ajoute). On recharge par l'API (source de vérité) et on surligne la ligne.
  // À la reconnexion, on recharge aussi : des événements ont pu être manqués.
  useEffect(() => {
    const surModification = (evenement) => {
      setSurligne(({ n }) => ({ id: evenement._id, n: n + 1 }));
      charger();
    };
    const evenements = ['ticket:cree', 'ticket:modifie', 'suiveur:ajoute'];
    for (const evenement of evenements) socket.on(evenement, surModification);
    socket.on('connect', charger);
    return () => {
      for (const evenement of evenements) socket.off(evenement, surModification);
      socket.off('connect', charger);
    };
  }, [charger]);

  function reessayer() {
    setErreur(false);
    setDonnees(null);
    charger();
  }

  const boutonNouveau = (
    <Button
      icone={Plus}
      className={styles.boutonNouveau}
      onClick={() => navigate('/tickets/nouveau')}
    >
      Nouveau ticket
    </Button>
  );
  const ligne = (ticket, suivi) => (
    <LigneTicket
      key={ticket._id === surligne.id ? `${ticket._id}-${surligne.n}` : ticket._id}
      ticket={ticket}
      suivi={suivi}
      surligne={ticket._id === surligne.id}
    />
  );

  // Nouveauté dans l'onglet `cle` : un événement en direct, pas encore vu, touche un de ses tickets
  // alors qu'on regarde l'autre onglet
  const nouveautePour = (cle, tickets) =>
    onglet !== cle &&
    surligne.n > evenementVu &&
    tickets.some((ticket) => ticket._id === surligne.id);

  const aucuneDemande = donnees && !donnees.recents.length && !donnees.suivis.length;
  let contenu;
  if (erreur) {
    contenu = (
      <ErrorState
        titre="Impossible de charger vos demandes"
        texte="Le serveur ne répond pas. Vos demandes ne sont pas perdues ; en cas d’urgence, appelez le 4400."
        onReessayer={reessayer}
      />
    );
  } else if (!donnees) {
    contenu = <Chargement />;
  } else if (aucuneDemande) {
    contenu = (
      <EmptyState
        icone={Inbox}
        titre="Aucune demande pour l’instant"
        texte="Un souci avec votre poste, le VPN ou une imprimante ? Signalez-le en moins d’une minute."
        action={boutonNouveau}
      />
    );
  } else {
    const { synthese, recents, suivis } = donnees;
    contenu = (
      <div className={styles.contenu}>
        <div className={styles.cartes}>
          <CarteSynthese
            icone={LoaderCircle}
            libelle="En cours"
            couleur={styles.enCours}
            carte={synthese.enCours}
          />
          <CarteSynthese
            icone={MessageCircleQuestion}
            libelle="Attendent ma réponse"
            couleur={styles.enAttente}
            carte={synthese.enAttente}
            complement={synthese.enAttente.depuis && formaterDepuisJours(synthese.enAttente.depuis)}
          />
          <CarteSynthese
            icone={CircleCheck}
            libelle="Terminés à confirmer"
            couleur={styles.termine}
            carte={synthese.aConfirmer}
            complement={
              synthese.aConfirmer.jusquau &&
              `jusqu’au ${formaterJourMois(synthese.aConfirmer.jusquau)}`
            }
          />
        </div>

        {/* Deux colonnes (fiche 02) : les demandes à gauche, l'état des services à droite (VIGIE-42) */}
        <div className={styles.colonnes}>
          <div className={styles.contenu}>
            {recents.length > 0 && suivis.length > 0 ? (
              // Les deux listes : une carte à onglets, pour que la colonne reste courte (le point
              // signale un changement en direct dans l'onglet qu'on ne regarde pas)
              <section className={styles.carte} aria-label="Mes demandes">
                <Tabs
                  libelle="Mes demandes"
                  classe={styles.racineOnglets}
                  classeBarre={styles.barreOnglets}
                  onglets={[
                    {
                      valeur: 'recents',
                      libelle: 'Mes tickets récents',
                      compteur: recents.length,
                      signal: nouveautePour('recents', recents),
                      texteSignal: 'nouveauté',
                    },
                    {
                      valeur: 'suivis',
                      libelle: 'Tickets que je suis',
                      compteur: suivis.length,
                      signal: nouveautePour('suivis', suivis),
                      texteSignal: 'nouveauté',
                    },
                  ]}
                  valeur={onglet}
                  onChange={(valeur) => {
                    setOnglet(valeur);
                    setEvenementVu(surligne.n);
                  }}
                >
                  {onglet === 'suivis' && (
                    <p className={`${styles.sousTitre} ${styles.noteOnglet}`}>
                      Signalés par d’autres, que vous suivez
                    </p>
                  )}
                  <ul className={styles.liste}>
                    {(onglet === 'suivis' ? suivis : recents).map((ticket) =>
                      ligne(ticket, onglet === 'suivis'),
                    )}
                  </ul>
                </Tabs>
              </section>
            ) : (
              <>
                {recents.length > 0 && (
                  <section className={styles.carte} aria-labelledby="recents">
                    <div className={styles.enteteCarte}>
                      <h2 id="recents" className={styles.titreCarte}>
                        Mes tickets récents
                      </h2>
                    </div>
                    <ul className={styles.liste}>
                      {recents.map((ticket) => ligne(ticket, false))}
                    </ul>
                  </section>
                )}
                {suivis.length > 0 && (
                  <section className={styles.carte} aria-labelledby="suivis">
                    <div className={styles.enteteCarte}>
                      <h2 id="suivis" className={styles.titreCarte}>
                        Tickets que je suis
                      </h2>
                      <span className={styles.sousTitre}>
                        Signalés par d’autres, que vous suivez
                      </span>
                    </div>
                    <ul className={styles.liste}>{suivis.map((ticket) => ligne(ticket, true))}</ul>
                  </section>
                )}
              </>
            )}
          </div>
          <CarteEtatServices />
        </div>
      </div>
    );
  }

  const phrase = donnees && phraseAccueil(donnees.synthese.priseEnCharge);
  return (
    <>
      <PageHeader />
      <div className={styles.page}>
        <div className={styles.accueil}>
          <div className={styles.salutation}>
            <h1 className="text-display-lg">Bonjour {utilisateur.prenom}</h1>
            {phrase && <p className={styles.phrase}>{phrase}</p>}
          </div>
          {donnees && !aucuneDemande && boutonNouveau}
        </div>
        {contenu}
      </div>
    </>
  );
}
