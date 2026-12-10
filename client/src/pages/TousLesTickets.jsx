import { ArrowDown, ArrowUp, ArrowUpDown, Eye, Plus, Search, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { appelerApi } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { Avatar } from '../composants/Avatar.jsx';
import { Button } from '../composants/Button.jsx';
import { EmptyState, ErrorState, Skeleton } from '../composants/Etats.jsx';
import { PageHeader } from '../composants/PageHeader.jsx';
import { Pagination } from '../composants/Pagination.jsx';
import { PriorityBadge } from '../composants/PriorityBadge.jsx';
import { PuceFiltre } from '../composants/PuceFiltre.jsx';
import { SlaBadge } from '../composants/SlaBadge.jsx';
import { StatusBadge } from '../composants/StatusBadge.jsx';
import { Tabs } from '../composants/Tabs.jsx';
import { IconeService, TRAIT_ICONE } from '../styles/icones.js';
import {
  LIBELLES_DOMAINE,
  LIBELLES_PRIORITE,
  LIBELLES_ROLE,
  LIBELLES_STATUT,
} from '../styles/libelles.js';
import { socket } from '../tempsReel/socket.js';
import { useIncidentsServices } from '../tempsReel/useIncidentsServices.js';
import { EtiquetteIncident } from '../composants/IncidentService.jsx';
import { formaterDepuis } from '../utils/dates.js';
import { detailSla, texteSla } from '../utils/sla.js';
import styles from './TousLesTickets.module.css';

// « Tous les tickets » (VIGIE-6, docs/ecrans/08-tous-les-tickets.md) : recherche, filtres, tri et
// pagination se font côté serveur (GET /api/tickets). Tout est dans l'adresse (?q=…&priorite=…) :
// on retrouve sa recherche en revenant d'une fiche, et on peut la partager.

const PAR_PAGE_DEFAUT = 10;
const DELAI_RECHERCHE = 300;

const options = (libelles) =>
  Object.entries(libelles).map(([valeur, libelle]) => ({ valeur, libelle }));
const STATUTS = Object.keys(LIBELLES_STATUT);
// Un onglet par statut, plus « Tous » (pas de statut dans l'adresse)
const ONGLETS = [
  { valeur: 'tous', libelle: 'Tous' },
  ...STATUTS.map((valeur) => ({ valeur, libelle: LIBELLES_STATUT[valeur] })),
];
const OPTIONS_PRIORITE = options(LIBELLES_PRIORITE);
const PRIORITES = Object.keys(LIBELLES_PRIORITE);
const DOMAINES = Object.keys(LIBELLES_DOMAINE);
const TAILLES_PAGE = ['10', '25', '50'];
const IDENTIFIANT = /^[0-9a-f]{24}$/i;
const OPTIONS_DOMAINE = options(LIBELLES_DOMAINE);

// Sens du premier clic sur une colonne : la plus haute priorité et l'échéance la plus proche d'abord
const TRIS = {
  echeance: { libelle: 'Échéance', premierSens: 'asc' },
  priorite: { libelle: 'Priorité', premierSens: 'desc' },
  statut: { libelle: 'Statut', premierSens: 'asc' },
};

// Filtres lus dans l'adresse. Une adresse modifiée à la main ou ancienne peut contenir des valeurs
// inconnues : on les ignore plutôt que d'envoyer une requête que l'API refuserait à chaque essai.
// Les filtres à choix multiple sont des listes séparées par des virgules (?priorite=HAUTE,CRITIQUE).
function lireFiltres(parametres) {
  const liste = (cle, valide) =>
    parametres.get(cle)?.split(',').filter(Boolean).filter(valide) ?? [];
  const tri = Object.hasOwn(TRIS, parametres.get('tri')) ? parametres.get('tri') : 'echeance';
  const ordre = ['asc', 'desc'].includes(parametres.get('ordre'))
    ? parametres.get('ordre')
    : TRIS[tri].premierSens;
  return {
    q: parametres.get('q') ?? '',
    statut: STATUTS.includes(parametres.get('statut')) ? parametres.get('statut') : 'tous',
    priorites: liste('priorite', (v) => PRIORITES.includes(v)),
    domaines: liste('domaine', (v) => DOMAINES.includes(v)),
    techniciens: liste('technicien', (v) => IDENTIFIANT.test(v)),
    tri,
    ordre,
    page: /^[1-9]\d*$/.test(parametres.get('page') ?? '') ? parametres.get('page') : '',
    parPage: TAILLES_PAGE.includes(parametres.get('parPage')) ? parametres.get('parPage') : '',
  };
}

// Requête à l'API construite à partir des seules valeurs reconnues (et non de l'adresse brute).
// L'API trie par création par défaut ; cet écran trie par échéance (tri toujours envoyé).
// Elle part du texte de l'adresse et renvoie un texte : une valeur simple, stable d'un rendu à l'autre.
function requeteApi(texteAdresse) {
  const filtres = lireFiltres(new URLSearchParams(texteAdresse));
  return new URLSearchParams(
    Object.entries({
      q: filtres.q,
      statut: filtres.statut === 'tous' ? '' : filtres.statut,
      priorite: filtres.priorites.join(','),
      domaine: filtres.domaines.join(','),
      technicien: filtres.techniciens.join(','),
      tri: filtres.tri,
      ordre: filtres.ordre,
      page: filtres.page,
      parPage: filtres.parPage,
    }).filter(([, valeur]) => valeur),
  ).toString();
}

function EnteteTriable({ colonne, tri, ordre, onTrier }) {
  const actif = tri === colonne;
  const Icone = !actif ? ArrowUpDown : ordre === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th scope="col" aria-sort={actif ? (ordre === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button
        type="button"
        className={`${styles.boutonTri} ${actif ? styles.triActif : ''}`}
        onClick={() => onTrier(colonne)}
        title={`Trier par ${TRIS[colonne].libelle}`}
      >
        {TRIS[colonne].libelle}
        <Icone size={13} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
      </button>
    </th>
  );
}

function Ligne({ ticket, minutesParJour, retour, incident }) {
  const navigate = useNavigate();
  const enRetard = ticket.sla?.niveau === 'EN_RETARD';
  const demandeur = ticket.demandeur && `${ticket.demandeur.prenom} ${ticket.demandeur.nom}`;
  return (
    <tr
      className={`${styles.ligne} ${enRetard ? styles.enRetard : ''}`}
      onClick={() => navigate(`/tickets/${ticket._id}`, { state: { retour } })}
    >
      <td className={`${styles.numero} chiffres`}>{ticket.reference}</td>
      <td>
        <div className={styles.cellTitre}>
          <IconeService nom={ticket.service?.nom} size={16} className={styles.iconeService} />
          <div className={styles.textesTitre}>
            {/* Le titre reste un vrai lien : c'est lui qu'on atteint au clavier */}
            <Link
              to={`/tickets/${ticket._id}`}
              state={{ retour }}
              className={styles.titre}
              title={ticket.titre}
            >
              {ticket.titre}
            </Link>
            <span className={styles.meta}>
              {[ticket.service?.nom, demandeur].filter(Boolean).join(' · ')}
              {/* Ticket d'une rafale ou d'un service perturbé (VIGIE-42, décision du 10/12) */}
              <EtiquetteIncident incident={incident} />
            </span>
          </div>
        </div>
      </td>
      <td>
        <StatusBadge statut={ticket.statut} />
      </td>
      <td>
        <PriorityBadge priorite={ticket.prioriteFinale} />
      </td>
      <td>
        {ticket.sla && (
          <SlaBadge
            niveau={ticket.sla.niveau}
            detail={detailSla(ticket.sla, minutesParJour)}
            texte={texteSla(ticket.sla, minutesParJour)}
          />
        )}
      </td>
      <td>
        <span className={styles.technicien}>
          <Avatar
            id={ticket.technicien?._id}
            prenom={ticket.technicien?.prenom}
            nom={ticket.technicien?.nom}
            taille={24}
          />
          {ticket.technicien ? (
            `${ticket.technicien.prenom} ${ticket.technicien.nom}`
          ) : (
            <span className={styles.nonAssigne}>Non assigné</span>
          )}
        </span>
      </td>
      <td className={`${styles.miseAJour} chiffres`}>{formaterDepuis(ticket.updatedAt)}</td>
    </tr>
  );
}

function Chargement() {
  return (
    <div aria-busy="true" aria-label="Chargement des tickets">
      {[1, 2, 3, 4, 5].map((n) => (
        <div key={n} className={styles.ligneSquelette}>
          <Skeleton largeur={56} hauteur={10} />
          <Skeleton largeur="60%" hauteur={12} />
          <Skeleton largeur={96} hauteur={24} rond />
          <Skeleton largeur={72} hauteur={12} />
        </div>
      ))}
    </div>
  );
}

export function TousLesTickets() {
  const { utilisateur } = useAuth();
  const incidentDe = useIncidentsServices(utilisateur.role);
  const navigate = useNavigate();
  const [parametres, setParametres] = useSearchParams();
  const location = useLocation();
  const [reponse, setReponse] = useState(null); // null : chargement
  const [erreur, setErreur] = useState(false);
  const [techniciens, setTechniciens] = useState([]);
  // Le champ se tape sans attendre le serveur : l'adresse (donc la requête) suit après une pause
  const [recherche, setRecherche] = useState(parametres.get('q') ?? '');

  const q = parametres.get('q') ?? '';
  // La recherche a changé sans passer par le champ (lien de la barre latérale, bouton Précédent) :
  // le champ la suit, sinon il remettrait l'ancien texte dans l'adresse
  const [qAffiche, setQAffiche] = useState(q);
  if (q !== qAffiche) {
    setQAffiche(q);
    if (recherche.trim() !== q) setRecherche(q);
  }
  const {
    statut,
    priorites,
    domaines,
    techniciens: techniciensChoisis,
    tri,
    ordre,
  } = lireFiltres(parametres);
  const lecteur = utilisateur.role === 'LECTEUR';

  // Change des paramètres de l'adresse ; toute modification de filtre revient à la page 1
  const modifier = useCallback(
    (changements, { garderPage = false } = {}) => {
      setParametres(
        (actuels) => {
          const suivants = new URLSearchParams(actuels);
          for (const [cle, valeur] of Object.entries(changements)) {
            if (valeur) suivants.set(cle, valeur);
            else suivants.delete(cle);
          }
          if (!garderPage) suivants.delete('page');
          return suivants;
        },
        { replace: true },
      );
    },
    [setParametres],
  );

  // Envoie la recherche à l'adresse après une pause dans la frappe
  useEffect(() => {
    if (recherche.trim() === q) return undefined;
    const minuteur = setTimeout(() => modifier({ q: recherche.trim() }), DELAI_RECHERCHE);
    return () => clearTimeout(minuteur);
  }, [recherche, q, modifier]);

  // Une réponse arrivée après une requête plus récente est ignorée (frappe rapide)
  const derniere = useRef(0);
  const requete = requeteApi(parametres.toString());
  const charger = useCallback(() => {
    const numero = ++derniere.current;
    appelerApi(`/tickets?${requete}`)
      .then((donnees) => {
        if (numero !== derniere.current) return;
        // On retient pour quelle requête ces lignes ont été chargées
        setReponse({ ...donnees, requete });
        setErreur(false);
      })
      .catch(() => {
        if (numero === derniere.current) setErreur(true);
      });
  }, [requete]);

  useEffect(() => {
    charger();
  }, [charger]);

  // Rechargement après un changement de filtre : les lignes affichées ne correspondent plus
  // (le temps réel recharge la même requête, en silence)
  const enCours = Boolean(reponse && reponse.requete !== requete);

  // Temps réel : l'API reste la source de vérité, on recharge la page affichée
  useEffect(() => {
    socket.on('ticket:cree', charger);
    socket.on('ticket:modifie', charger);
    return () => {
      socket.off('ticket:cree', charger);
      socket.off('ticket:modifie', charger);
    };
  }, [charger]);

  // Liste du filtre « Technicien » ; sans elle, le filtre n'est simplement pas proposé
  useEffect(() => {
    appelerApi('/tickets/gestionnaires')
      .then(setTechniciens)
      .catch(() => setTechniciens([]));
  }, []);

  function trierPar(colonne) {
    if (colonne === tri) modifier({ ordre: ordre === 'asc' ? 'desc' : 'asc' });
    else modifier({ tri: colonne, ordre: '' });
  }

  function reinitialiser() {
    setRecherche('');
    setParametres({}, { replace: true });
  }

  const choisir = (cle) => (valeurs) => modifier({ [cle]: valeurs.join(',') });
  const optionsTechnicien = techniciens.map((t) => ({
    valeur: t._id,
    libelle: `${t.prenom} ${t.nom}`,
  }));
  // Puces actives, dans l'ordre de la barre : pour le message « aucun résultat »
  const actives = [
    ['Statut', statut === 'tous' ? [] : [statut], ONGLETS],
    ['Priorité', priorites, OPTIONS_PRIORITE],
    ['Domaine', domaines, OPTIONS_DOMAINE],
    ['Technicien', techniciensChoisis, optionsTechnicien],
  ]
    .map(([libelle, valeurs, choix]) => {
      const noms = choix.filter((o) => valeurs.includes(o.valeur)).map((o) => o.libelle);
      return noms.length > 0 && `${libelle} : ${noms.join(', ')}`;
    })
    .filter(Boolean);
  // Compte aussi un technicien absent de la liste (désactivé depuis) : « Réinitialiser » doit apparaître
  const filtree = Boolean(
    q || statut !== 'tous' || priorites.length || domaines.length || techniciensChoisis.length,
  );
  // Retour depuis la fiche : vers cette liste, avec ses filtres
  const retour = { chemin: location.pathname + location.search, libelle: 'Tous les tickets' };

  let contenu;
  // Une erreur s'affiche même si une page avait déjà été chargée : ces lignes ne correspondent plus
  // aux filtres choisis
  if (erreur) {
    contenu = (
      <ErrorState
        titre="Impossible de charger les tickets"
        texte="Le serveur ne répond pas. Réessayez dans un instant."
        onReessayer={() => {
          setErreur(false);
          setReponse(null);
          charger();
        }}
      />
    );
  } else if (!reponse) {
    contenu = (
      <div className={styles.carte}>
        <Chargement />
      </div>
    );
  } else if (!reponse.tickets.length && reponse.total > 0) {
    // Page au-delà de la dernière (filtre resserré depuis) : retour à la première
    contenu = (
      <EmptyState
        icone={Search}
        titre="Cette page n’existe plus"
        action={<Button onClick={() => modifier({ page: '' })}>Revenir à la première page</Button>}
      />
    );
  } else if (!reponse.tickets.length) {
    contenu = filtree ? (
      <EmptyState
        icone={Search}
        titre="Aucun ticket ne correspond"
        texte={`${[q && `« ${q} »`, ...actives].filter(Boolean).join(' avec ')}. Essayez d’élargir les filtres.`}
        action={
          <Button variante="secondaire" onClick={reinitialiser}>
            Effacer les filtres
          </Button>
        }
      />
    ) : (
      <EmptyState icone={Search} titre="Aucun ticket pour l’instant" />
    );
  } else {
    contenu = (
      <div className={`${styles.carte} ${enCours ? styles.rechargement : ''}`} aria-busy={enCours}>
        <div className={styles.defilement}>
          <table className={styles.tableau}>
            <thead>
              <tr>
                <th scope="col">N°</th>
                <th scope="col">Titre</th>
                <EnteteTriable colonne="statut" tri={tri} ordre={ordre} onTrier={trierPar} />
                <EnteteTriable colonne="priorite" tri={tri} ordre={ordre} onTrier={trierPar} />
                <EnteteTriable colonne="echeance" tri={tri} ordre={ordre} onTrier={trierPar} />
                <th scope="col">Technicien</th>
                <th scope="col">Mise à jour</th>
              </tr>
            </thead>
            <tbody>
              {reponse.tickets.map((ticket) => (
                <Ligne
                  key={ticket._id}
                  ticket={ticket}
                  minutesParJour={reponse.minutesParJour}
                  retour={retour}
                  incident={incidentDe(ticket)}
                />
              ))}
            </tbody>
          </table>
        </div>
        <Pagination
          page={reponse.page}
          parPage={reponse.parPage}
          total={reponse.total}
          onChange={(p) => modifier({ page: p > 1 ? String(p) : '' }, { garderPage: true })}
          onChangeParPage={(n) => modifier({ parPage: n === PAR_PAGE_DEFAUT ? '' : String(n) })}
        />
      </div>
    );
  }

  return (
    <>
      <PageHeader />
      <div className={styles.page}>
        <div className={styles.titreLigne}>
          <h1 className="text-display-lg">Tous les tickets</h1>
          {!lecteur && (
            <Button icone={Plus} onClick={() => navigate('/tickets/nouveau')}>
              Nouveau ticket
            </Button>
          )}
        </div>

        {lecteur && (
          <p className={styles.lectureSeule}>
            <Eye size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
            Lecture seule · {utilisateur.prenom} {utilisateur.nom}, {LIBELLES_ROLE.LECTEUR}. Aucune
            action de modification n’est proposée.
          </p>
        )}

        <Tabs
          libelle="Statuts"
          onglets={ONGLETS}
          valeur={statut}
          onChange={(valeur) => modifier({ statut: valeur === 'tous' ? '' : valeur })}
        >
          <div className={styles.corps}>
            <div className={styles.filtres} role="search">
              <div className={styles.recherche}>
                <Search size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
                <input
                  type="search"
                  className={styles.champ}
                  placeholder="Titre, n°, service"
                  aria-label="Rechercher un ticket par titre, numéro ou service"
                  value={recherche}
                  onChange={(event) => setRecherche(event.target.value)}
                />
              </div>
              <PuceFiltre
                libelle="Priorité"
                valeurs={priorites}
                options={OPTIONS_PRIORITE}
                onChange={choisir('priorite')}
              />
              <PuceFiltre
                libelle="Domaine"
                valeurs={domaines}
                options={OPTIONS_DOMAINE}
                onChange={choisir('domaine')}
              />
              {(optionsTechnicien.length > 0 || techniciensChoisis.length > 0) && (
                <PuceFiltre
                  libelle="Technicien"
                  valeurs={techniciensChoisis}
                  options={optionsTechnicien}
                  onChange={choisir('technicien')}
                />
              )}
              {(filtree || recherche) && (
                <Button variante="tertiaire" icone={X} onClick={reinitialiser}>
                  Réinitialiser
                </Button>
              )}
            </div>

            {contenu}
          </div>
        </Tabs>
      </div>
    </>
  );
}
