import {
  Activity,
  ArrowRight,
  Bell,
  ChartColumn,
  Copy,
  Ellipsis,
  House,
  Inbox,
  Plus,
  Search,
  Server,
  Ticket,
  Trash,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Avatar } from '../composants/Avatar.jsx';
import { BandeauPerturbation } from '../composants/BandeauPerturbation.jsx';
import { EncartIncident, EtiquetteIncident } from '../composants/IncidentService.jsx';
import { Button, IconButton } from '../composants/Button.jsx';
import { Select, TextArea, TextField } from '../composants/Champs.jsx';
import { ChampDemandeur } from '../composants/ChampDemandeur.jsx';
import { CopierLienTicket } from '../composants/CopierLienTicket.jsx';
import { PersonnesEnCopie } from '../composants/PersonnesEnCopie.jsx';
import { ChoiceGroup } from '../composants/ChoiceCard.jsx';
import { CommentBubble } from '../composants/CommentBubble.jsx';
import { CarteContestation, EncartRouvert } from '../composants/Contestation.jsx';
import { DelaisParDomaine } from '../composants/DelaisParDomaine.jsx';
import { DelayEstimate } from '../composants/DelayEstimate.jsx';
import { DuplicatePanel } from '../composants/DuplicatePanel.jsx';
import { EchangesTicket } from '../composants/EchangesTicket.jsx';
import { FileDrop } from '../composants/FileDrop.jsx';
import { EmptyState, ErrorState, Skeleton } from '../composants/Etats.jsx';
import { EtatServiceBadge } from '../composants/EtatServiceBadge.jsx';
import { FenetreEtatService } from '../composants/FenetreEtatService.jsx';
import { HistoriqueTicket } from '../composants/HistoriqueTicket.jsx';
import { Interrupteur } from '../composants/Interrupteur.jsx';
import { MenuStatut } from '../composants/MenuStatut.jsx';
import { Modal } from '../composants/Modal.jsx';
import { Pagination } from '../composants/Pagination.jsx';
import { PriorityBadge } from '../composants/PriorityBadge.jsx';
import { PresenceAvatars } from '../composants/PresenceAvatars.jsx';
import { PuceFiltre } from '../composants/PuceFiltre.jsx';
import { ProgressTracker } from '../composants/ProgressTracker.jsx';
import { PositionFile } from '../composants/SuiviFile.jsx';
import { Sidebar } from '../composants/Sidebar.jsx';
import { SlaBadge } from '../composants/SlaBadge.jsx';
import { StatusBadge } from '../composants/StatusBadge.jsx';
import { Tabs } from '../composants/Tabs.jsx';
import { ICONES_IMPACT, ICONES_STATUT, iconeService } from '../styles/icones.js';
import {
  DESCRIPTIONS_IMPACT,
  LIBELLES_IMPACT,
  LIBELLES_PRIORITE,
  LIBELLES_SLA,
  LIBELLES_STATUT,
} from '../styles/libelles.js';
import styles from './Styleguide.module.css';

// Page de développement uniquement (absente du build de production) : catalogue des
// composants du design system, à comparer avec les captures de docs/ecrans/.
// Les données sont celles de la démo du handoff.

// Valeurs lues dans libelles.js : jamais réécrites à la main (elles suivent l'API)
const STATUTS = Object.keys(LIBELLES_STATUT);
const PRIORITES = Object.keys(LIBELLES_PRIORITE);
const DETAILS_SLA = {
  DANS_LES_TEMPS: 'reste 2 h',
  ECHEANCE_PROCHE: 'reste 25 min',
  EN_RETARD: 'de 3 h',
  SUSPENDU: 'depuis 4 j',
};
const SLA = Object.keys(LIBELLES_SLA).map((niveau) => ({ niveau, detail: DETAILS_SLA[niveau] }));

const COULEURS = [
  {
    famille: 'Marque — Pétrole',
    prefixe: '--color-brand-',
    cles: [50, 100, 200, 300, 400, 500, 600, 700, 800, 900],
  },
  {
    famille: 'Neutres chauds',
    prefixe: '--color-neutral-',
    cles: [0, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900],
  },
  { famille: 'Graphiques', prefixe: '--color-chart-', cles: [1, 2, 3, 4, 5, 6] },
];

const TYPOGRAPHIE = [
  ['text-display-xl', 'Bonjour Awa.'],
  ['text-display-lg', 'Mes demandes'],
  ['text-heading-lg', 'Évaluation de la situation'],
  ['text-heading-md', 'État des services'],
  ['text-heading-sm', 'VPN inaccessible'],
  ['text-body-lg', 'Impossible de me connecter au VPN depuis ce matin.'],
  ['text-body-md', 'Mamadou Koné a pris en charge votre demande.'],
  ['text-body-sm', 'INC-1024 · Awa Diallo · il y a 5 min'],
  ['text-label', 'Service concerné'],
  ['text-caption', '17 nov. 2026, 10:24'],
  ['text-numeric-xl', '24 · 4,6/5 · 12 %'],
];

const ETATS_BOUTON = [
  ['Par défaut', undefined],
  ['Survol', 'survol'],
  ['Focus clavier', 'focus'],
  ['Actif', 'actif'],
  ['Désactivé', 'desactive'],
  ['Chargement', 'chargement'],
];

const BOUTONS = [
  {
    variante: 'primaire',
    nom: 'Primaire',
    libelle: 'Nouveau ticket',
    icone: Plus,
    chargement: 'Création…',
  },
  { variante: 'secondaire', nom: 'Secondaire', libelle: 'Annuler', chargement: 'Chargement…' },
  {
    variante: 'tertiaire',
    nom: 'Tertiaire',
    libelle: 'Voir tout',
    icone: ArrowRight,
    chargement: 'Chargement…',
  },
  {
    variante: 'danger',
    nom: 'Danger',
    libelle: 'Désactiver',
    icone: Trash,
    chargement: 'Désactivation…',
  },
];

const LIGNES_DEMO = [
  {
    id: 'INC-1022',
    titre: 'Accès à l’ERP impossible',
    statut: 'NOUVEAU',
    priorite: 'CRITIQUE',
    sla: { niveau: 'ECHEANCE_PROCHE', detail: 'reste 25 min' },
  },
  {
    id: 'INC-1024',
    titre: 'VPN inaccessible',
    statut: 'EN_COURS',
    priorite: 'HAUTE',
    sla: { niveau: 'EN_RETARD', detail: 'de 3 h' },
  },
  {
    id: 'INC-1023',
    titre: 'Imprimante en panne (Bât. A)',
    statut: 'EN_ATTENTE_DEMANDEUR',
    priorite: 'MOYENNE',
    sla: { niveau: 'SUSPENDU' },
  },
];

// Barres latérales des quatre rôles, telles que dessinées dans le handoff (capture composants-03-barre-laterale-et-en-tete)
const BARRES = [
  {
    utilisateur: { prenom: 'Awa', nom: 'Diallo', role: 'CLIENT', paire: 1 },
    entrees: [
      { chemin: '/demo/mes-demandes', libelle: 'Mes demandes', icone: House, actif: true },
      { chemin: '/demo/nouveau', libelle: 'Nouveau ticket', icone: Plus },
      { chemin: '/demo/services', libelle: 'État des services', icone: Activity },
    ],
  },
  {
    utilisateur: { prenom: 'Mamadou', nom: 'Koné', role: 'GESTIONNAIRE', paire: 2 },
    entrees: [
      { chemin: '/demo/ma-file', libelle: 'À traiter', icone: Inbox, compteur: 3, actif: true },
      { chemin: '/demo/tickets', libelle: 'Tous les tickets', icone: Ticket },
      { chemin: '/demo/nouveau', libelle: 'Nouveau ticket', icone: Plus },
      { chemin: '/demo/pilotage', libelle: 'Pilotage', icone: ChartColumn },
      { chemin: '/demo/services', libelle: 'État des services', icone: Activity },
    ],
  },
  {
    utilisateur: { prenom: 'Karim', nom: 'Benali', role: 'ADMIN', paire: 4 },
    entrees: [
      { chemin: '/demo/ma-file', libelle: 'À traiter', icone: Inbox, compteur: 2 },
      { chemin: '/demo/tickets', libelle: 'Tous les tickets', icone: Ticket },
      { chemin: '/demo/nouveau', libelle: 'Nouveau ticket', icone: Plus },
      { chemin: '/demo/pilotage', libelle: 'Pilotage', icone: ChartColumn },
      { chemin: '/demo/services', libelle: 'État des services', icone: Activity },
      {
        chemin: '/demo/utilisateurs',
        libelle: 'Utilisateurs',
        icone: Users,
        section: 'Administration',
        actif: true,
      },
      { chemin: '/demo/catalogue', libelle: 'Services', icone: Server },
    ],
  },
  {
    utilisateur: { prenom: 'Claire', nom: 'Fontaine', role: 'LECTEUR', paire: 6 },
    entrees: [
      {
        chemin: '/demo/tickets',
        libelle: 'Tous les tickets',
        icone: Ticket,
        etiquette: 'Lecture seule',
        actif: true,
      },
      { chemin: '/demo/pilotage', libelle: 'Pilotage', icone: ChartColumn },
      { chemin: '/demo/services', libelle: 'État des services', icone: Activity },
    ],
  },
];

const AVATARS = [
  ['Awa', 'Diallo'],
  ['Mamadou', 'Koné'],
  ['Léa', 'Martin'],
  ['Karim', 'Benali'],
  ['Sophie', 'Laurent'],
  ['Claire', 'Fontaine'],
];

// Historique de la capture composants-03-frise.png, au format de GET /api/tickets/:id
const AWA = { _id: 'awa', prenom: 'Awa', nom: 'Diallo' };
const MAMADOU = { _id: 'mamadou', prenom: 'Mamadou', nom: 'Koné' };
const HISTORIQUE_DEMO = [
  {
    _id: '1',
    auteur: AWA,
    champ: 'statut',
    ancienneValeur: null,
    nouvelleValeur: 'NOUVEAU',
    date: '2026-11-17T09:24:00Z',
  },
  {
    _id: '2',
    auteur: MAMADOU,
    champ: 'statut',
    ancienneValeur: 'NOUVEAU',
    nouvelleValeur: 'EN_COURS',
    date: '2026-11-17T10:02:00Z',
  },
  {
    _id: '3',
    auteur: MAMADOU,
    champ: 'technicien',
    ancienneValeur: null,
    nouvelleValeur: MAMADOU,
    date: '2026-11-17T10:02:00Z',
  },
  {
    _id: '4',
    auteur: MAMADOU,
    champ: 'priorite',
    ancienneValeur: 'MOYENNE',
    nouvelleValeur: 'HAUTE',
    motif: 'Deux sites touchés, l’équipe commerciale ne peut plus accéder au CRM.',
    date: '2026-11-17T10:05:00Z',
  },
  {
    _id: '5',
    auteur: MAMADOU,
    champ: 'domaine',
    ancienneValeur: 'APPLICATIF',
    nouvelleValeur: 'RESEAU',
    date: '2026-11-17T10:42:00Z',
  },
  {
    _id: '6',
    auteur: MAMADOU,
    champ: 'statut',
    ancienneValeur: 'EN_COURS',
    nouvelleValeur: 'TERMINE',
    date: '2026-11-17T14:10:00Z',
  },
  {
    _id: '7',
    auteur: AWA,
    champ: 'statut',
    ancienneValeur: 'TERMINE',
    nouvelleValeur: 'EN_COURS',
    motif: 'Le CRM est de nouveau inaccessible depuis Lyon.',
    date: '2026-11-17T15:38:00Z',
  },
];

// Échanges de la capture 05 (VIGIE-52), au format de GET /api/tickets/:id. Heures locales, comparées
// à MAINTENANT_ECHANGES pour afficher l'heure seule (« 11:02 »)
const MAINTENANT_ECHANGES = new Date('2026-11-17T16:00:00');
const AWA_CLIENT = { ...AWA, role: 'CLIENT' };
const MAMADOU_GESTIONNAIRE = { ...MAMADOU, role: 'GESTIONNAIRE' };
const KARIM_GESTIONNAIRE = { _id: 'karim', prenom: 'Karim', nom: 'Benali', role: 'GESTIONNAIRE' };
const COMMENTAIRES_DEMO = [
  {
    _id: 'c1',
    auteur: MAMADOU_GESTIONNAIRE,
    texte: 'Bonjour Awa, je prends en charge votre demande. Je vérifie le service VPN.',
    date: '2026-11-17T11:02:00',
  },
  {
    _id: 'c2',
    auteur: AWA_CLIENT,
    texte: 'Merci ! D’autres collègues de l’agence ont le même problème depuis ce matin.',
    date: '2026-11-17T11:20:00',
  },
  // Note interne de la capture 06 (VIGIE-47) : absente de la vue Client, comme dans l'API
  {
    _id: 'n1',
    auteur: KARIM_GESTIONNAIRE,
    texte:
      'Même cause que l’incident du 3 nov. : certificat expiré. Prévoir une alerte à 30 jours.',
    interne: true,
    date: '2026-11-17T11:31:00',
  },
  {
    _id: 'c3',
    auteur: MAMADOU_GESTIONNAIRE,
    texte: 'Le certificat du serveur VPN a expiré, je le renouvelle. Retour prévu avant 16:24.',
    date: '2026-11-17T15:51:00',
  },
];
const TICKET_ECHANGES = {
  demandeur: AWA,
  nbSuiveurs: 8,
  commentaires: COMMENTAIRES_DEMO,
  historique: HISTORIQUE_DEMO,
};

// Carte d'échanges dans ses états : vue Client, vue Gestionnaire, fil vide avec erreur d'envoi.
// L'envoi est simulé : le message s'ajoute au fil, sans appel à l'API
function DemoEchanges() {
  const [vue, setVue] = useState('client');
  const [commentaires, setCommentaires] = useState(COMMENTAIRES_DEMO);
  const moi = vue === 'client' ? AWA_CLIENT : MAMADOU_GESTIONNAIRE;
  const vide = vue === 'vide';

  async function envoyer(texte, interne) {
    if (vide) return false;
    const date = new Date(MAINTENANT_ECHANGES).toISOString();
    setCommentaires([
      ...commentaires,
      { _id: `demo-${commentaires.length}`, auteur: moi, texte, interne, date },
    ]);
    return true;
  }
  // Le serveur retire les notes internes pour un client (VIGIE-47) : la démo fait de même
  const visibles =
    vue === 'client' ? commentaires.filter((commentaire) => !commentaire.interne) : commentaires;

  return (
    <div className={styles.colonneDemo}>
      <Tabs
        libelle="État de la carte d’échanges"
        onglets={[
          { valeur: 'client', libelle: 'Client (fiche 05)' },
          { valeur: 'gestionnaire', libelle: 'Gestionnaire (fiche 06)' },
          { valeur: 'vide', libelle: 'Vide · erreur d’envoi' },
        ]}
        valeur={vue}
        onChange={setVue}
      >
        <EchangesTicket
          key={vue}
          ticket={{
            ...TICKET_ECHANGES,
            nbSuiveurs: vide ? 0 : TICKET_ECHANGES.nbSuiveurs,
            commentaires: vide ? [] : visibles,
          }}
          utilisateurId={moi._id}
          support={vue !== 'client'}
          onEnvoyer={envoyer}
          erreur={vide ? 'Le message n’a pas pu être envoyé. Réessayez.' : undefined}
          nouveaux={vue === 'gestionnaire' ? new Set(['c2']) : undefined}
          maintenant={MAINTENANT_ECHANGES}
          // « en train d'écrire… » (VIGIE-13) : l'autre partie de l'échange
          ecrivent={vide ? [] : [vue === 'client' ? MAMADOU_GESTIONNAIRE : AWA_CLIENT]}
        />
      </Tabs>
    </div>
  );
}

function Bloc({ titre, note, children }) {
  return (
    <section className={styles.bloc}>
      <div className={styles.entete}>
        <h2 className="text-heading-lg">{titre}</h2>
        {note && <span className="text-body-sm texte-secondaire">{note}</span>}
      </div>
      {children}
    </section>
  );
}

// Contestation (VIGIE-30) : ticket terminé, contestable encore 15 jours
const CONTESTATION_DEMO = {
  contestation: { possible: true, jusquau: '2026-11-29T09:30:00Z' },
  resolution: {
    solution: 'Boîte aux lettres réindexée, envoi rétabli.',
    auteur: { prenom: 'Karim', nom: 'Benali' },
  },
};

const OPTIONS_IMPACT = Object.keys(LIBELLES_IMPACT).map((valeur) => ({
  valeur,
  titre: LIBELLES_IMPACT[valeur],
  description: DESCRIPTIONS_IMPACT[valeur],
  icone: ICONES_IMPACT[valeur],
}));
const OPTIONS_SERVICE = ['VPN', 'Messagerie', 'ERP', 'Autre / je ne sais pas'].map((nom) => ({
  valeur: nom,
  titre: nom,
  icone: iconeService(nom),
}));
// Échéance de démonstration : demain à 11 h
const ESTIMATION_DEMO = {
  prioriteCalculee: 'HAUTE',
  echeanceSla: new Date(new Date().setHours(35, 0, 0, 0)).toISOString(),
};

// Les cartes de choix ont besoin d'un état pour montrer la sélection et les flèches du clavier
const JALONS_DEMO = [
  { libelle: 'Reçu', detail: '17 nov., 10:24', etat: 'fait' },
  { libelle: 'Vu par le support', detail: '17 nov., 10:40', etat: 'fait' },
  {
    libelle: 'Pris en charge',
    detail: 'Mamadou Koné, 11:02',
    etat: 'courant',
    mention: 'En attente de votre réponse',
  },
  { libelle: 'Terminé', detail: 'prévu avant le 20/11 à 11 h', etat: 'aVenir' },
];

// Ticket NOUVEAU (VIGIE-41) : frise sur « Vu par le support », position et estimation
// (réponse de GET /api/tickets/:id/suivi, en minutes ouvrées ; journée ouvrée de 540 min)
const JALONS_NOUVEAU_DEMO = [
  { libelle: 'Reçu', detail: '17 nov., 10:24', etat: 'fait' },
  { libelle: 'Vu par le support', etat: 'courant' },
  { libelle: 'Pris en charge', etat: 'aVenir' },
  { libelle: 'Terminé', detail: 'prévu avant le 20/11 à 11 h', etat: 'aVenir' },
];
const SUIVI_FILE_DEMO = {
  position: 4,
  estimation: { minMinutes: 60, maxMinutes: 150 },
  minutesParJour: 540,
};

// Le menu et la modale ont besoin d'un état pour être manipulés sur la page
// Délais moyens par domaine (VIGIE-24) : réponse de GET /api/pilotage/delais, en minutes ouvrées
// (ordres de grandeur du seed de démonstration ; journée ouvrée de 540 min)
const DELAIS_DEMO = [
  { domaine: 'RESEAU', pec: [602, 59], res: [1475, 51] },
  { domaine: 'INFRASTRUCTURE', pec: [523, 114], res: [1364, 96] },
  { domaine: 'APPLICATIF', pec: [473, 118], res: [1235, 101] },
  { domaine: 'BASE_DE_DONNEES', pec: [95, 3], res: [null, 0] },
  { domaine: 'A_QUALIFIER', pec: [null, 0], res: [null, 0] },
].map(({ domaine, pec, res }) => ({
  domaine,
  priseEnCharge: { moyenneMinutes: pec[0], nbTickets: pec[1] },
  resolution: { moyenneMinutes: res[0], nbTickets: res[1] },
}));

const ETATS_DELAIS = [
  { valeur: 'normal', libelle: 'Normal' },
  { valeur: 'vide', libelle: 'Vide' },
  { valeur: 'chargement', libelle: 'Chargement' },
  { valeur: 'erreur', libelle: 'Erreur' },
];

function DemoDelais() {
  const [etat, setEtat] = useState('normal');
  const [domaines, setDomaines] = useState(DELAIS_DEMO);
  // Temps réel : la page recharge l'API ; ici, un ticket Réseau pris en charge en 50 min arrive
  const simulerMiseAJour = () =>
    setDomaines((actuels) =>
      actuels.map((ligne) => {
        if (ligne.domaine !== 'RESEAU') return ligne;
        const { moyenneMinutes, nbTickets } = ligne.priseEnCharge;
        return {
          ...ligne,
          priseEnCharge: {
            moyenneMinutes: Math.round((moyenneMinutes * nbTickets + 50) / (nbTickets + 1)),
            nbTickets: nbTickets + 1,
          },
        };
      }),
    );
  return (
    <div className={styles.colonneDemo}>
      <Tabs libelle="État du graphique" onglets={ETATS_DELAIS} valeur={etat} onChange={setEtat}>
        <DelaisParDomaine
          domaines={etat === 'vide' ? [] : domaines}
          minutesParJour={540}
          chargement={etat === 'chargement'}
          erreur={etat === 'erreur'}
          onReessayer={() => setEtat('normal')}
          texteVide="Du 1er au 3 nov. 2026. Choisissez une période plus large."
          actionVide={<Button variante="secondaire">Voir ce mois</Button>}
        />
      </Tabs>
      {etat === 'normal' && (
        <div className={styles.ligneOutils}>
          <Button variante="secondaire" onClick={simulerMiseAJour}>
            Simuler une prise en charge en direct
          </Button>
        </div>
      )}
    </div>
  );
}

function DemoStatut() {
  const [statut, setStatut] = useState('EN_COURS');
  const [modale, setModale] = useState(false);
  return (
    <div className={styles.colonneDemo}>
      <div className={styles.ligneOutils}>
        <MenuStatut
          statut={statut}
          possibles={['EN_ATTENTE_DEMANDEUR', 'TERMINE', 'ABANDONNE']}
          onChoisir={setStatut}
        />
        <StatusBadge statut={statut} taille={28} />
        <Button variante="secondaire" onClick={() => setModale(true)}>
          Ouvrir une modale
        </Button>
      </div>
      <Modal
        ouverte={modale}
        titre="Abandonner le ticket"
        onFermer={() => setModale(false)}
        actions={
          <>
            <Button variante="secondaire" onClick={() => setModale(false)}>
              Annuler
            </Button>
            <Button variante="danger" onClick={() => setModale(false)}>
              Abandonner
            </Button>
          </>
        }
      >
        <p>Le ticket sera clos sans résolution. Le demandeur verra le motif.</p>
        <TextArea libelle="Motif" obligatoire erreur="Ce champ est obligatoire." />
      </Modal>
    </div>
  );
}

const PERSONNES_DEMO = [
  { _id: 'demo-1', prenom: 'Awa', nom: 'Diallo', ticketsOuverts: 2 },
  { _id: 'demo-2', prenom: 'Léa', nom: 'Martin', ticketsOuverts: 0 },
];
const rechercherDemo = async (q) =>
  PERSONNES_DEMO.filter((p) => `${p.prenom} ${p.nom}`.toLowerCase().includes(q.toLowerCase()));

function DemoChoix() {
  const [demandeur, setDemandeur] = useState(null);
  const [copies, setCopies] = useState([]);
  const [impact, setImpact] = useState('MOYEN');
  const [service, setService] = useState(null);
  return (
    <div className={styles.colonneDemo}>
      <ChampDemandeur
        obligatoire
        aide="Gestionnaire : ticket créé pour un tiers."
        valeur={demandeur}
        onChoisir={setDemandeur}
        rechercher={rechercherDemo}
      />
      <PersonnesEnCopie personnes={copies} onChange={setCopies} rechercher={rechercherDemo} />
      <ChoiceGroup
        question="Qui est touché ?"
        obligatoire
        options={OPTIONS_IMPACT}
        valeur={impact}
        onChange={setImpact}
      />
      <ChoiceGroup
        compacte
        question="Service concerné"
        obligatoire
        options={OPTIONS_SERVICE}
        valeur={service}
        onChange={setService}
        erreur={service ? undefined : 'Choisissez un service, ou « Autre / je ne sais pas ».'}
      />
      <DelayEstimate estimation={null} />
      <DelayEstimate estimation={ESTIMATION_DEMO} />
    </div>
  );
}

// Onglets de « À traiter » (VIGIE-50) et de la fiche ticket : un état pour les manipuler
const ONGLETS_FILE = [
  {
    valeur: 'aPrendre',
    libelle: 'À prendre',
    icone: ICONES_STATUT.NOUVEAU,
    compteur: 3,
    signal: true,
    texteSignal: 'nouveau ticket',
  },
  {
    valeur: 'enCours',
    libelle: 'Mes tickets en cours',
    icone: ICONES_STATUT.EN_COURS,
    compteur: 4,
  },
  {
    valeur: 'enAttente',
    libelle: 'En attente du demandeur',
    icone: ICONES_STATUT.EN_ATTENTE_DEMANDEUR,
    compteur: 2,
  },
];
const ONGLETS_FICHE = [
  { valeur: 'echanges', libelle: 'Échanges', compteur: 5 },
  { valeur: 'historique', libelle: 'Historique' },
];

function DemoOnglets() {
  const [file, setFile] = useState('enCours');
  const [fiche, setFiche] = useState('echanges');
  return (
    <div className={styles.colonneDemo}>
      <Tabs libelle="Parties de la file" onglets={ONGLETS_FILE} valeur={file} onChange={setFile}>
        <p className="text-body-sm texte-secondaire">
          Panneau « {ONGLETS_FILE.find((o) => o.valeur === file).libelle} » · point sur « À prendre
          » : nouveau ticket arrivé pendant qu’on regarde un autre onglet
        </p>
      </Tabs>
      <Tabs libelle="Fiche ticket" onglets={ONGLETS_FICHE} valeur={fiche} onChange={setFiche}>
        <p className="text-body-sm texte-secondaire">Sans icône : fiche ticket</p>
      </Tabs>
    </div>
  );
}

// Interrupteur et cartes de rôle de l'écran Utilisateurs (fiche 12, VIGIE-37)
function DemoAdministration() {
  const [actif, setActif] = useState(true);
  const [role, setRole] = useState('CLIENT');
  return (
    <div className={styles.colonneDemo}>
      <Interrupteur actif={actif} onChange={setActif} libelle="Compte de Léa Martin" />
      <Interrupteur actif={false} onChange={() => {}} libelle="Compte de Claire Fontaine" />
      <Interrupteur actif onChange={() => {}} libelle="Votre compte" disabled />
      <ChoiceGroup
        question="Rôle"
        obligatoire
        moyenne
        valeur={role}
        onChange={setRole}
        options={[
          { valeur: 'CLIENT', titre: 'Client', description: 'Déclare et suit ses tickets' },
          {
            valeur: 'GESTIONNAIRE',
            titre: 'Gestionnaire',
            description: 'Traite, accède au pilotage',
          },
          { valeur: 'ADMIN', titre: 'Administrateur', description: 'Utilisateurs et services' },
          { valeur: 'LECTEUR', titre: 'Lecteur', description: 'Tout voir, lecture seule' },
        ]}
      />
    </div>
  );
}

function DemoFiltres() {
  const [priorite, setPriorite] = useState(['HAUTE', 'CRITIQUE']);
  const [domaine, setDomaine] = useState([]);
  const [page, setPage] = useState(2);
  return (
    <div className={styles.colonneDemo}>
      <div className={styles.rangeeDemo}>
        <PuceFiltre
          libelle="Priorité"
          valeurs={priorite}
          onChange={setPriorite}
          options={Object.entries(LIBELLES_PRIORITE).map(([valeur, libelle]) => ({
            valeur,
            libelle,
          }))}
        />
        <PuceFiltre
          libelle="Domaine"
          valeurs={domaine}
          onChange={setDomaine}
          options={[{ valeur: 'RESEAU', libelle: 'Réseau' }]}
        />
      </div>
      <Pagination
        page={page}
        parPage={10}
        total={45}
        onChange={setPage}
        onChangeParPage={() => {}}
      />
    </div>
  );
}

// Suggestions de doublons de la démo : titre, service, statut, date d'ouverture (cadrage 9.3)
const SUGGESTIONS_DEMO = [
  {
    _id: 'demo-1027',
    titre: 'Coupure VPN sur le site de Lyon',
    service: { nom: 'VPN' },
    statut: 'EN_COURS',
    createdAt: new Date(Date.now() - 12 * 60000).toISOString(),
  },
  {
    _id: 'demo-1024',
    titre: 'VPN inaccessible',
    service: { nom: 'VPN' },
    statut: 'EN_COURS',
    createdAt: new Date(Date.now() - 3 * 3600000).toISOString(),
  },
];

function DoublonsDemo() {
  const [rejoints, setRejoints] = useState({ 'demo-1024': { concernes: 4 } });
  return (
    <div className={styles.colonneDemo}>
      <DuplicatePanel
        recherche="vpn ne marche plus"
        etat="resultats"
        suggestions={SUGGESTIONS_DEMO}
        rejoints={rejoints}
        onRejoindre={({ _id }) => setRejoints({ ...rejoints, [_id]: { concernes: 10 } })}
      />
      <DuplicatePanel etat="attente" />
      <DuplicatePanel etat="chargement" />
      <DuplicatePanel etat="resultats" suggestions={[]} />
      <DuplicatePanel etat="erreur" onReessayer={() => {}} />
    </div>
  );
}

// Bandeau d'un service perturbé (VIGIE-42) : message public du support, sans aucun ticket visible
const PERTURBATION_DEMO = {
  nom: 'VPN',
  message: 'Connexion impossible depuis le site de Lyon. Le support est mobilisé.',
  depuis: new Date(Date.now() - 40 * 60000).toISOString(),
  ticketSuivi: { _id: 'demo-1027', dejaConcerne: false, concernes: 7 },
};

// Panne d'un ticket (VIGIE-42) : encart de la fiche 06 et étiquette des listes
const PANNE_DEMO = {
  type: 'PANNE',
  service: 'Messagerie',
  tickets: 7,
  fenetreMinutes: 30,
  debut: new Date(Date.now() - 20 * 60 * 1000),
};
const PERTURBE_DEMO = {
  type: 'PERTURBE',
  service: 'Messagerie',
  depuis: new Date(Date.now() - 10 * 60 * 1000),
  message: 'Les envois de mails sont bloqués, l’équipe réseau intervient.',
};

function PerturbationDemo() {
  const [rejoint, setRejoint] = useState(null);
  const [fenetre, setFenetre] = useState(null);
  return (
    <div className={styles.colonneDemo}>
      <div className={styles.rangeeBadges}>
        <EtatServiceBadge etat="OPERATIONNEL" />
        <EtatServiceBadge etat="PERTURBE" />
        <EtatServiceBadge etat="OPERATIONNEL" discret />
      </div>
      <BandeauPerturbation
        service={PERTURBATION_DEMO}
        rejoint={rejoint}
        onRejoindre={() => setRejoint({ _id: 'demo-1027', reference: 'VIG-1027', concernes: 8 })}
      />
      <BandeauPerturbation service={{ ...PERTURBATION_DEMO, ticketSuivi: null }} />
      <EncartIncident incident={PANNE_DEMO} />
      <EncartIncident incident={PERTURBE_DEMO} />
      <div className={styles.rangee}>
        <EtiquetteIncident incident={PANNE_DEMO} />
        <EtiquetteIncident incident={PERTURBE_DEMO} />
      </div>
      <div className={styles.rangee}>
        <Button variante="secondaire" taille="sm" onClick={() => setFenetre('OPERATIONNEL')}>
          Signaler une perturbation
        </Button>
        <Button variante="secondaire" taille="sm" onClick={() => setFenetre('PERTURBE')}>
          Déclarer rétabli
        </Button>
      </div>
      {fenetre && (
        <FenetreEtatService
          service={{ nom: 'VPN', etat: fenetre }}
          onFermer={() => setFenetre(null)}
          onValider={async () => setFenetre(null)}
        />
      )}
    </div>
  );
}

function LigneDemo({ ligne }) {
  return (
    <div className={`${styles.ligne} ${ligne.sla.niveau === 'EN_RETARD' ? styles.enRetard : ''}`}>
      <span className="text-body-sm texte-secondaire chiffres">{ligne.id}</span>
      <span className={styles.titreLigne}>{ligne.titre}</span>
      <span className={styles.badges}>
        <StatusBadge statut={ligne.statut} taille={26} />
        <PriorityBadge priorite={ligne.priorite} taille={26} />
        <SlaBadge {...ligne.sla} taille={26} />
      </span>
    </div>
  );
}

export function Styleguide() {
  return (
    <div className={styles.page}>
      <header className={styles.titre}>
        <span className="text-label texte-secondaire">
          Développement uniquement · à comparer avec les maquettes
        </span>
        <h1 className="text-display-lg">Design system</h1>
      </header>

      <Bloc titre="Couleurs" note="Tokens de styles/tokens.css">
        {COULEURS.map(({ famille, prefixe, cles }) => (
          <div key={famille} className={styles.famille}>
            <span className="text-label">{famille}</span>
            <div className={styles.nuancier}>
              {cles.map((cle) => (
                <div key={cle} className={styles.nuance}>
                  <span
                    className={styles.pastille}
                    style={{ background: `var(${prefixe}${cle})` }}
                  />
                  <span className="text-caption texte-secondaire">
                    {prefixe}
                    {cle}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </Bloc>

      <Bloc titre="FileDrop" note="Zone de dépôt · 64 px · Lin et Sable">
        <FileDrop fichiers={[]} onChange={() => {}} />
      </Bloc>

      <Bloc titre="Typographie" note="Figtree · une classe par usage (styles/typographie.css)">
        {TYPOGRAPHIE.map(([classe, exemple]) => (
          <div key={classe} className={styles.typo}>
            <span className="text-label">.{classe}</span>
            <span className={classe}>{exemple}</span>
          </div>
        ))}
      </Bloc>

      <Bloc titre="Boutons" note="Hauteur 40 (md) · 32 (sm) · une seule action primaire par écran">
        <div className={styles.grilleBoutons}>
          <span />
          {ETATS_BOUTON.map(([nom]) => (
            <span key={nom} className="text-caption texte-secondaire">
              {nom}
            </span>
          ))}
          {BOUTONS.map((bouton) => (
            <div key={bouton.variante} className={styles.rangee}>
              <span className="text-label">{bouton.nom}</span>
              {ETATS_BOUTON.map(([nom, etat]) => (
                <div key={nom}>
                  <Button
                    variante={bouton.variante}
                    icone={bouton.icone}
                    etat={etat}
                    disabled={etat === 'desactive'}
                    chargement={etat === 'chargement' ? bouton.chargement : undefined}
                  >
                    {bouton.libelle}
                  </Button>
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className={styles.ligneOutils}>
          <Button variante="secondaire" taille="sm" icone={Copy}>
            Je suis aussi concerné
          </Button>
          <IconButton icone={Search} libelle="Rechercher" />
          <IconButton icone={Bell} libelle="Notifications" etat="survol" />
          <IconButton icone={Ellipsis} libelle="Plus d’actions" etat="focus" />
        </div>
      </Bloc>

      <Bloc
        titre="Statut"
        note="Pastille : fond teinté, bordure, icône et libellé · hauteurs 24 · 26 · 28"
      >
        {[24, 26, 28].map((taille) => (
          <div key={taille} className={styles.rangeeBadges}>
            <span className="text-caption texte-secondaire">{taille} px</span>
            {STATUTS.map((statut) => (
              <StatusBadge key={statut} statut={statut} taille={taille} />
            ))}
          </div>
        ))}
      </Bloc>

      <Bloc
        titre="Priorité"
        note="Barres de signal sans fond, Critique compris (décision du 20/11)"
      >
        {[24, 26].map((taille) => (
          <div key={taille} className={styles.rangeeBadges}>
            <span className="text-caption texte-secondaire">{taille} px</span>
            {PRIORITES.map((priorite) => (
              <PriorityBadge key={priorite} priorite={priorite} taille={taille} />
            ))}
          </div>
        ))}
      </Bloc>

      <Bloc
        titre="Délai (SLA)"
        note="Étiquette rectangulaire · fond teinté seulement quand il faut agir"
      >
        {[24, 26, 28].map((taille) => (
          <div key={taille} className={styles.rangeeBadges}>
            <span className="text-caption texte-secondaire">{taille} px</span>
            {SLA.map((sla) => (
              <SlaBadge key={sla.niveau} {...sla} taille={taille} />
            ))}
          </div>
        ))}
        <div className={styles.rangeeBadges}>
          <span className="text-caption texte-secondaire">Court</span>
          <SlaBadge niveau="ECHEANCE_PROCHE" detail="reste 34 min" court />
          <SlaBadge niveau="SUSPENDU" court />
        </div>
      </Bloc>

      <Bloc
        titre="Une ligne, trois formes"
        note="Puis la même ligne en niveaux de gris : la forme et le libellé portent l’information"
      >
        <div className={styles.tableau}>
          {LIGNES_DEMO.map((ligne) => (
            <LigneDemo key={ligne.id} ligne={ligne} />
          ))}
        </div>
        <div className={`${styles.tableau} ${styles.gris}`}>
          {LIGNES_DEMO.map((ligne) => (
            <LigneDemo key={ligne.id} ligne={ligne} />
          ))}
        </div>
      </Bloc>

      <Bloc
        titre="Onglets"
        note="Style souligné · seul l’actif est surligné · ← → Début Fin au clavier"
      >
        <DemoOnglets />
      </Bloc>

      <Bloc titre="Filtres et pagination" note="Puce active : bordure Pétrole · pied de tableau">
        <DemoFiltres />
      </Bloc>

      <Bloc
        titre="Interrupteur et rôle"
        note="Écran Utilisateurs · 32 × 18 · cartes de rôle 2 × 2 (ChoiceGroup moyenne)"
      >
        <DemoAdministration />
      </Bloc>

      <Bloc titre="Champs" note="Libellé au-dessus · 40 px (44 dans les formulaires de création)">
        <div className={styles.colonneDemo}>
          <TextField
            libelle="Titre"
            obligatoire
            grand
            defaultValue="vpn ne marche plus"
            aide="Résumez le problème en quelques mots"
            compteur={{ valeur: 18, max: 120 }}
          />
          <TextField libelle="Titre" obligatoire erreur="Le titre est obligatoire." />
          <TextField libelle="Quel message d’erreur ?" facultatif disabled />
          <TextArea libelle="Que se passe-t-il ?" obligatoire grand />
          <Select
            libelle="Nouvelle priorité"
            obligatoire
            defaultValue="CRITIQUE"
            apercu={<PriorityBadge priorite="CRITIQUE" />}
          >
            {Object.entries(LIBELLES_PRIORITE).map(([valeur, libelle]) => (
              <option key={valeur} value={valeur}>
                {libelle}
              </option>
            ))}
          </Select>
        </div>
      </Bloc>

      <Bloc
        titre="Cartes de choix et délai estimé"
        note="role=radio · flèches au clavier · variante compacte pour le service"
      >
        <DemoChoix />
      </Bloc>

      <Bloc
        titre="Copier le lien du ticket"
        note="VIGIE-51 · bouton accessible · succès 2 s · raccourci Alt + Maj + L sur la fiche"
      >
        <div className={styles.colonneDemo}>
          <span>
            VIG-0042 <CopierLienTicket ticketId="665a1f0c2b7e4a0000000001" raccourci={false} />
          </span>
        </div>
      </Bloc>

      <Bloc titre="Suivi de la demande" note="4 jalons (décision 9.11) · fait, en cours, à venir">
        <ProgressTracker
          jalons={JALONS_DEMO}
          message="Le support attend votre réponse. Le délai reprendra quand le support reprendra votre demande."
        />
      </Bloc>

      <Bloc
        titre="Position dans la file"
        note="VIGIE-41 · ticket Nouveau · estimation absente sous 10 tickets comparables · chargement, erreur"
      >
        <ProgressTracker
          jalons={JALONS_NOUVEAU_DEMO}
          message="Votre demande est arrivée. Résolution prévue avant le 20/11 à 11 h."
        >
          <PositionFile suivi={SUIVI_FILE_DEMO} />
        </ProgressTracker>
        <PositionFile suivi={{ ...SUIVI_FILE_DEMO, position: 1, estimation: null }} />
        <PositionFile chargement />
        <PositionFile erreur />
      </Bloc>

      <Bloc
        titre="Contestation"
        note="Demandeur seul · 15 jours après la clôture · motif de 10 caractères minimum · satisfaction de 1 à 5, facultative, 7 jours, corrigeable sur la page puis définitive"
      >
        {/* VIGIE-25 : étoiles proposées (pas encore noté), puis note donnée, figée ; la dernière
            carte est hors délai pour contester et pour noter */}
        <CarteContestation
          ticket={{ ...CONTESTATION_DEMO, notationPossible: true }}
          onRouvrir={async () => false}
          onNoter={async () => false}
        />
        <CarteContestation
          ticket={{ ...CONTESTATION_DEMO, satisfaction: 4 }}
          onRouvrir={async () => false}
          onNoter={async () => false}
        />
        <CarteContestation
          ticket={{ ...CONTESTATION_DEMO, contestation: { possible: false } }}
          onRouvrir={async () => false}
          onNoter={async () => false}
        />
        <EncartRouvert technicien={{ prenom: 'Karim', nom: 'Benali' }} />
      </Bloc>

      <Bloc
        titre="Historique"
        note="TimelineItem · qui, quoi, quand · ordre chronologique · avant → après"
      >
        <div className={styles.carteDemo}>
          <HistoriqueTicket historique={HISTORIQUE_DEMO} demandeur={AWA} />
        </div>
      </Bloc>

      <Bloc
        titre="Bulles d’échange"
        note="CommentBubble · reçue à gauche, envoyée à droite (« Vous »), note interne (fond Lin, tirets, VIGIE-47) · avatar 32 · largeur max. 80 %"
      >
        <div className={styles.carteDemo}>
          <div className={styles.colonneDemo}>
            <CommentBubble
              auteur={MAMADOU_GESTIONNAIRE}
              date="2026-11-17T11:02:00"
              texte="Bonjour Awa, je prends en charge votre demande. Je vérifie le service VPN."
              maintenant={MAINTENANT_ECHANGES}
            />
            <CommentBubble
              auteur={AWA_CLIENT}
              date="2026-11-17T11:20:00"
              texte="Merci ! D’autres collègues de l’agence ont le même problème depuis ce matin."
              envoye
              maintenant={MAINTENANT_ECHANGES}
            />
            <CommentBubble
              auteur={KARIM_GESTIONNAIRE}
              date="2026-11-17T11:31:00"
              texte="Même cause que l’incident du 3 nov. : certificat expiré. Prévoir une alerte à 30 jours."
              interne
              maintenant={MAINTENANT_ECHANGES}
            />
          </div>
        </div>
      </Bloc>

      <Bloc
        titre="Échanges et historique"
        note="Fiches 05 et 06 · onglets Tabs avec compteurs · champ de réponse 48 px · case « Note interne » (Gestionnaire, VIGIE-47 ; notes absentes de la vue Client) · temps réel : bulle en surbrillance (Gestionnaire)"
      >
        <DemoEchanges />
      </Bloc>

      <Bloc
        titre="Changer le statut et fenêtre modale"
        note="Statuts possibles fournis par l'API · <dialog> natif : focus piégé, Échap ferme"
      >
        <DemoStatut />
      </Bloc>

      <Bloc
        titre="Délais moyens par domaine"
        note="Pilotage (VIGIE-24) · barres verticales groupées, une échelle commune · --color-chart-1 et -2 · légende"
      >
        <DemoDelais />
      </Bloc>

      <Bloc titre="États vide, erreur, chargement" note="Icône 32 sans illustration · une action">
        <div className={styles.colonneDemo}>
          <EmptyState
            icone={Inbox}
            titre="Aucune demande pour l’instant"
            texte="Un souci avec votre poste, le VPN ou une imprimante ? Signalez-le en moins d’une minute."
            action={<Button icone={Plus}>Nouveau ticket</Button>}
          />
          <ErrorState
            titre="Impossible de charger vos demandes"
            texte="Le serveur ne répond pas. Vos demandes ne sont pas perdues ; en cas d’urgence, appelez le 4400."
            onReessayer={() => {}}
          />
          <Skeleton largeur="60%" />
          <Skeleton largeur={80} hauteur={26} rond />
        </div>
      </Bloc>

      <Bloc
        titre="Panneau « Ce problème est peut-être déjà signalé »"
        note="Dès 3 caractères, 300 ms après la dernière frappe · 1 à 3 tickets"
      >
        <DoublonsDemo />
      </Bloc>

      <Bloc
        titre="État des services (VIGIE-42)"
        note="EtatServiceBadge · BandeauPerturbation (service perturbé) · FenetreEtatService · EncartIncident et EtiquetteIncident (ticket d'une panne)"
      >
        <PerturbationDemo />
      </Bloc>

      <Bloc titre="Avatars" note="24 · 32 · 36 · 40 px · une paire de couleurs par personne">
        {[24, 32, 36, 40].map((taille) => (
          <div key={taille} className={styles.rangeeBadges}>
            <span className="text-caption texte-secondaire">{taille} px</span>
            {AVATARS.map(([prenom, nom], index) => (
              <Avatar key={nom} prenom={prenom} nom={nom} paire={index + 1} taille={taille} />
            ))}
            <Avatar taille={taille} />
          </div>
        ))}
      </Bloc>

      <Bloc
        titre="PresenceAvatars"
        note="Présence en temps réel · fiche 06 · avatars 32 superposés"
      >
        <div className={styles.colonneDemo}>
          <PresenceAvatars personnes={[{ id: 'demo-1', prenom: 'Karim', nom: 'Benali' }]} />
          <PresenceAvatars
            personnes={[
              { id: 'demo-2', prenom: 'Karim', nom: 'Benali' },
              { id: 'demo-3', prenom: 'Sophie', nom: 'Laurent' },
            ]}
          />
          <PresenceAvatars
            personnes={[
              { id: 'demo-4', prenom: 'Mamadou', nom: 'Koné' },
              { id: 'demo-5', prenom: 'Sophie', nom: 'Laurent' },
              { id: 'demo-6', prenom: 'Karim', nom: 'Benali' },
            ]}
          />
        </div>
      </Bloc>

      <Bloc titre="Barre latérale par rôle" note="248 px · Encre brune · le menu dépend du rôle">
        {/* Les liens de démonstration ne doivent pas quitter la page */}
        <div className={styles.barres} onClickCapture={(event) => event.preventDefault()}>
          {BARRES.map(({ utilisateur, entrees }) => (
            <div key={utilisateur.role} className={styles.barre}>
              <Sidebar entrees={entrees} utilisateur={utilisateur} onDeconnexion={() => {}} />
            </div>
          ))}
        </div>
      </Bloc>
    </div>
  );
}
