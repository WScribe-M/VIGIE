import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  CircleCheck,
  Info,
  Paperclip,
  PenLine,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { appelerApi } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { BandeauPerturbation } from '../composants/BandeauPerturbation.jsx';
import { Button } from '../composants/Button.jsx';
import { ChampDemandeur } from '../composants/ChampDemandeur.jsx';
import { TextArea, TextField } from '../composants/Champs.jsx';
import { ChoiceGroup } from '../composants/ChoiceCard.jsx';
import { DelayEstimate } from '../composants/DelayEstimate.jsx';
import { DuplicatePanel } from '../composants/DuplicatePanel.jsx';
import { ErrorState, Skeleton } from '../composants/Etats.jsx';
import { PageHeader } from '../composants/PageHeader.jsx';
import { PiecesJointesCreation } from '../composants/PiecesJointesCreation.jsx';
import { PersonnesEnCopie } from '../composants/PersonnesEnCopie.jsx';
import {
  ICONES_CANAL,
  ICONES_IMPACT,
  ICONES_URGENCE,
  IconeService,
  iconeService,
  TRAIT_ICONE,
} from '../styles/icones.js';
import {
  DESCRIPTIONS_IMPACT,
  DESCRIPTIONS_URGENCE,
  LIBELLES_CANAL,
  LIBELLES_IMPACT,
  LIBELLES_URGENCE,
} from '../styles/libelles.js';
import { formaterEcheance } from '../utils/dates.js';
import { formaterTaille } from '../utils/fichiers.js';
import { useEtatServices } from '../tempsReel/useEtatServices.js';
import styles from './NouveauTicket.module.css';

// Création d'un ticket en deux étapes (docs/ecrans/03-creer-un-ticket.md, VIGIE-3).
// Le client ne choisit ni la priorité ni le délai : il répond à deux questions, le serveur calcule.
// Suggestions de doublons pendant la saisie du titre : VIGIE-15. Pièces jointes : VIGIE-35.
// Bandeau d'un service perturbé, mis à jour en direct (service:etat) : VIGIE-42.

const TITRE_MAX = 120;
// Suggestions de doublons (fiche 03) : dès 3 caractères, 300 ms après la dernière frappe
const RECHERCHE_MIN = 3;
const DELAI_RECHERCHE = 300;
const ETAPES = ['Décrire le problème', 'Évaluer la situation'];

// Les clés viennent de constantes.js via libelles.js : on ne réécrit pas les valeurs
const optionsDe = (libelles, descriptions, icones) =>
  Object.keys(libelles).map((valeur) => ({
    valeur,
    titre: libelles[valeur],
    description: descriptions[valeur],
    icone: icones[valeur],
  }));
const OPTIONS_IMPACT = optionsDe(LIBELLES_IMPACT, DESCRIPTIONS_IMPACT, ICONES_IMPACT);
const OPTIONS_URGENCE = optionsDe(LIBELLES_URGENCE, DESCRIPTIONS_URGENCE, ICONES_URGENCE);

// Canaux proposés au support (fiche 04) : « Vigie » est réservé aux tickets créés par le demandeur
const OPTIONS_CANAL = ['TELEPHONE', 'EMAIL', 'DIRECT'].map((valeur) => ({
  valeur,
  titre: LIBELLES_CANAL[valeur],
  icone: ICONES_CANAL[valeur],
}));

const VIDE = {
  titre: '',
  probleme: '',
  depuis: '',
  messageErreur: '',
  service: null,
  demandeur: null,
  canal: null,
};

function verifierEtape1(champs, support) {
  const erreurs = {};
  if (support && !champs.demandeur) erreurs.demandeur = 'Choisissez le demandeur.';
  if (support && !champs.canal) erreurs.canal = 'Choisissez le canal d’origine.';
  if (!champs.titre.trim()) erreurs.titre = 'Le titre est obligatoire.';
  if (!champs.probleme.trim()) erreurs.probleme = 'Décrivez ce qui se passe.';
  if (!champs.depuis.trim()) erreurs.depuis = 'Indiquez depuis quand.';
  if (!champs.service) erreurs.service = 'Choisissez un service, ou « Autre / je ne sais pas ».';
  return erreurs;
}

function verifierEtape2(reponses) {
  const erreurs = {};
  if (!reponses.impact) erreurs.impact = 'Choisissez une réponse.';
  if (!reponses.urgence) erreurs.urgence = 'Choisissez une réponse.';
  return erreurs;
}

function Etapes({ courante }) {
  return (
    <ol className={styles.etapes} aria-label="Étapes">
      {ETAPES.map((libelle, index) => {
        const numero = index + 1;
        const etat = numero < courante ? 'faite' : numero === courante ? 'courante' : 'aVenir';
        return (
          <li
            key={libelle}
            className={`${styles.etape} ${styles[etat]}`}
            aria-current={etat === 'courante' ? 'step' : undefined}
          >
            {index > 0 && <span className={styles.trait} aria-hidden="true" />}
            <span className={styles.rond} aria-hidden="true">
              {etat === 'faite' ? <Check size={14} strokeWidth={3} /> : numero}
            </span>
            {libelle}
          </li>
        );
      })}
    </ol>
  );
}

function BandeauErreurs({ nombre, message, refBandeau }) {
  return (
    <div ref={refBandeau} className={styles.bandeau} role="alert" tabIndex={-1}>
      <CircleAlert size={18} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
      {message ?? (
        <span>
          <strong>
            {nombre} {nombre > 1 ? 'champs à compléter' : 'champ à compléter'}
          </strong>{' '}
          avant de continuer.
        </span>
      )}
    </div>
  );
}

function NomService({ nom }) {
  return (
    <>
      <IconeService nom={nom} size={16} />
      {nom}
    </>
  );
}

// « Je suis aussi concerné » réussi (parcours 1, étape 3) : le client suit le ticket, sans en créer
function RattachementReussi({ ticket }) {
  return (
    <div className={styles.succes} role="status">
      <CircleCheck size={20} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
      <div>
        <p className={styles.succesTitre}>Vous suivez maintenant {ticket.reference}</p>
        <p>
          Pas besoin de créer un nouveau ticket : chaque avancée vous sera notifiée.{' '}
          {ticket.concernes > 1
            ? `${ticket.concernes} personnes sont concernées.`
            : '1 personne est concernée.'}
        </p>
        <Link className={styles.lienSucces} to={`/tickets/${ticket._id}`}>
          Voir le ticket
        </Link>
      </div>
    </div>
  );
}

function Confirmation({ ticket, demandeur }) {
  const navigate = useNavigate();
  return (
    <div className={styles.confirmation} role="status">
      <CircleCheck
        className={styles.iconeSucces}
        size={32}
        strokeWidth={TRAIT_ICONE}
        aria-hidden="true"
      />
      <h2 className={styles.titreConfirmation}>Ticket {ticket.reference} créé</h2>
      <p className={styles.texteConfirmation}>
        Résolution prévue avant {formaterEcheance(ticket.echeanceSla)}.{' '}
        {demandeur
          ? 'Le demandeur est prévenu de la création.'
          : 'Chaque étape vous sera notifiée ici et par e-mail.'}
      </p>
      <Button onClick={() => navigate(`/tickets/${ticket._id}`)}>
        {demandeur ? 'Ouvrir le ticket' : 'Suivre ma demande'}
      </Button>
    </div>
  );
}

// Annuaire des demandeurs : GET /utilisateurs/annuaire?q= (Gestionnaire et Administrateur)
const rechercherDemandeurs = (q) =>
  appelerApi(`/utilisateurs/annuaire?${new URLSearchParams({ q })}`);

export function NouveauTicket() {
  const navigate = useNavigate();
  const { utilisateur } = useAuth();
  // Gestionnaire et Administrateur créent pour un tiers (VIGIE-14, fiche 04)
  const support = utilisateur.role !== 'CLIENT';
  const pageParente = support
    ? { chemin: '/tickets', libelle: 'Tous les tickets' }
    : { chemin: '/mes-demandes', libelle: 'Mes demandes' };
  const refBandeau = useRef(null);
  const [etape, setEtape] = useState(1);
  const [champs, setChamps] = useState(VIDE);
  const [reponses, setReponses] = useState({ impact: null, urgence: null });
  const [erreurs, setErreurs] = useState({});
  const [services, setServices] = useState(null); // null : chargement
  const [erreurServices, setErreurServices] = useState(false);
  const [estimation, setEstimation] = useState(null); // { cle, resultat }
  const [envoi, setEnvoi] = useState(false);
  const [erreurServeur, setErreurServeur] = useState(null);
  const [ticketCree, setTicketCree] = useState(null);
  const [piecesJointes, setPiecesJointes] = useState([]);
  const [personnesEnCopie, setPersonnesEnCopie] = useState([]);
  // Doublons : dernière réponse de la recherche, tickets rejoints et rattachement en cours
  const [similaires, setSimilaires] = useState(null); // { cle, suggestions } ou { cle, erreur }
  const [essaiRecherche, setEssaiRecherche] = useState(0);
  const [rejoints, setRejoints] = useState({});
  const [dernierRejoint, setDernierRejoint] = useState(null);
  const [rattachement, setRattachement] = useState(null); // { id, enCours } ou { id, erreur }
  // État des services (VIGIE-42) : bandeau dès que le client choisit un service perturbé
  const { lignes: etatsServices } = useEtatServices();

  // Les états ne changent que dans la réponse de l'API, jamais directement dans l'effet
  const chargerServices = () =>
    appelerApi('/services')
      .then(setServices)
      .catch(() => setErreurServices(true));
  useEffect(() => {
    chargerServices();
  }, []);

  function rechargerServices() {
    setErreurServices(false);
    setServices(null);
    chargerServices();
  }

  // Délai estimé : calculé par le serveur dès que les deux questions ont une réponse.
  // On le garde avec les réponses qui l'ont produit (cle) : une ancienne estimation n'est jamais affichée.
  const cleEstimation =
    reponses.impact && reponses.urgence ? `${reponses.impact}-${reponses.urgence}` : null;
  useEffect(() => {
    if (!cleEstimation) return;
    const [impact, urgence] = cleEstimation.split('-');
    appelerApi(`/tickets/estimation?${new URLSearchParams({ impact, urgence })}`)
      .then((resultat) => setEstimation({ cle: cleEstimation, resultat }))
      .catch(() => setEstimation(null));
  }, [cleEstimation]);
  const estimationAffichee = estimation?.cle === cleEstimation ? estimation.resultat : null;

  // Suggestions de doublons (VIGIE-15) : appel REST à chaque pause de 300 ms dans la frappe.
  // Une réponse arrivée après une frappe plus récente est ignorée (annulee) : elle ne remplace
  // jamais les suggestions du titre actuel.
  const titreRecherche = champs.titre.trim();
  // Pas de suggestions de doublons pour le support : il décrit le problème d'un tiers
  const recherche = !support && titreRecherche.length >= RECHERCHE_MIN ? titreRecherche : null;
  const cleRecherche = recherche && `${essaiRecherche}:${recherche}`;
  useEffect(() => {
    if (!cleRecherche) return;
    const titre = cleRecherche.slice(cleRecherche.indexOf(':') + 1);
    let annulee = false;
    const minuteur = setTimeout(() => {
      appelerApi(`/tickets/similaires?${new URLSearchParams({ titre })}`)
        .then((suggestions) => !annulee && setSimilaires({ cle: cleRecherche, titre, suggestions }))
        .catch(() => !annulee && setSimilaires({ cle: cleRecherche, titre, erreur: true }));
    }, DELAI_RECHERCHE);
    return () => {
      annulee = true;
      clearTimeout(minuteur);
    };
  }, [cleRecherche]);

  // Pendant la frappe, les suggestions précédentes restent affichées jusqu'à la réponse suivante
  // (pas de clignotement) ; squelettes seulement s'il n'y a encore rien à montrer
  const similairesAJour = similaires?.cle === cleRecherche;
  let etatDoublons = 'resultats';
  if (!recherche) etatDoublons = 'attente';
  else if (similaires?.erreur) etatDoublons = similairesAJour ? 'erreur' : 'chargement';
  else if (!similaires) etatDoublons = 'chargement';

  // « Je suis aussi concerné », depuis une suggestion (VIGIE-15) ou le bandeau de perturbation
  // (VIGIE-42, même route) : le bandeau affiche lui-même la confirmation (sousLeTitre = false)
  async function rejoindre(suggestion, sousLeTitre = true) {
    setRattachement({ id: suggestion._id, enCours: true });
    try {
      const ticket = await appelerApi(`/tickets/${suggestion._id}/suiveurs`, { methode: 'POST' });
      setRejoints((actuels) => ({ ...actuels, [ticket._id]: ticket }));
      if (sousLeTitre) setDernierRejoint(ticket);
      setRattachement(null);
    } catch (err) {
      setRattachement({ id: suggestion._id, erreur: err.message });
    }
  }

  // Après chaque envoi refusé, le bandeau d'erreurs prend le focus : le lecteur d'écran l'annonce
  // et la page y remonte. Seulement à l'envoi (envois), pas pendant la frappe.
  const [envois, setEnvois] = useState(0);
  useEffect(() => {
    if (envois) refBandeau.current?.focus();
  }, [envois, erreurServeur]);

  // Corriger un champ efface son erreur : le message ne reste pas affiché sur un champ rempli
  function effacerErreur(champ) {
    if (erreurs[champ]) {
      const restantes = { ...erreurs };
      delete restantes[champ];
      setErreurs(restantes);
    }
  }
  const changerChamp = (champ, valeur) => {
    setChamps({ ...champs, [champ]: valeur });
    effacerErreur(champ);
  };
  const changerReponse = (question, valeur) => {
    setReponses({ ...reponses, [question]: valeur });
    effacerErreur(question);
  };
  const modifier = (champ) => (event) => changerChamp(champ, event.target.value);
  const service = services?.find((s) => s._id === champs.service);
  // Service choisi déclaré perturbé par le support (jamais sur une simple rafale, cadrage 9.8)
  const perturbation =
    !support && champs.service
      ? etatsServices?.find((ligne) => ligne._id === champs.service && ligne.etat === 'PERTURBE')
      : null;
  const idSuivi = perturbation?.ticketSuivi?._id;

  function continuer(event) {
    event.preventDefault();
    const trouvees = verifierEtape1(champs, support);
    setErreurs(trouvees);
    setEnvois((n) => n + 1);
    if (!Object.keys(trouvees).length) setEtape(2);
  }

  async function creer(event) {
    event.preventDefault();
    const trouvees = verifierEtape2(reponses);
    setErreurs(trouvees);
    setEnvois((n) => n + 1);
    setErreurServeur(null);
    if (Object.keys(trouvees).length) return;

    setEnvoi(true);
    try {
      const corps = new FormData();
      corps.append('titre', champs.titre);
      corps.append(
        'description',
        JSON.stringify({
          probleme: champs.probleme,
          depuis: champs.depuis,
          messageErreur: champs.messageErreur,
        }),
      );
      corps.append('service', champs.service);
      corps.append('impact', reponses.impact);
      corps.append('urgence', reponses.urgence);
      if (!support && personnesEnCopie.length) {
        corps.append('enCopie', JSON.stringify(personnesEnCopie.map((p) => p._id)));
      }
      // Création pour un tiers (VIGIE-14) : demandeur et canal, acceptés seulement du support
      if (support) {
        corps.append('demandeur', champs.demandeur._id);
        corps.append('canal', champs.canal);
      }

      for (const fichier of piecesJointes) {
        corps.append('piecesJointes', fichier);
      }

      const ticket = await appelerApi('/tickets', {
        methode: 'POST',
        corps,
      });
      setTicketCree(ticket);
    } catch (err) {
      setErreurServeur(err.message);
    } finally {
      setEnvoi(false);
    }
  }

  const nombreErreurs = Object.keys(erreurs).length;

  return (
    <>
      <PageHeader retour={pageParente} />
      <div className={styles.page}>
        <div className={styles.entete}>
          <h1 className="text-display-lg">Nouveau ticket</h1>
          {!ticketCree && <Etapes courante={etape} />}
        </div>

        {ticketCree ? (
          <Confirmation ticket={ticketCree} demandeur={support ? champs.demandeur : null} />
        ) : (
          <div className={styles.colonnes}>
            {etape === 1 ? (
              <form className={styles.formulaire} onSubmit={continuer} noValidate>
                {nombreErreurs > 0 && (
                  <BandeauErreurs nombre={nombreErreurs} refBandeau={refBandeau} />
                )}
                {support && (
                  <>
                    <ChampDemandeur
                      obligatoire
                      aide="Gestionnaire : ticket créé pour un tiers."
                      valeur={champs.demandeur}
                      onChoisir={(personne) => changerChamp('demandeur', personne)}
                      rechercher={rechercherDemandeurs}
                      erreur={erreurs.demandeur}
                    />
                    <ChoiceGroup
                      compacte
                      question="Canal d’origine"
                      obligatoire
                      options={OPTIONS_CANAL}
                      valeur={champs.canal}
                      onChange={(canal) => changerChamp('canal', canal)}
                      erreur={erreurs.canal}
                    />
                  </>
                )}
                <TextField
                  libelle="Titre"
                  obligatoire
                  grand
                  maxLength={TITRE_MAX}
                  value={champs.titre}
                  onChange={modifier('titre')}
                  aide="Résumez le problème en quelques mots"
                  compteur={{ valeur: champs.titre.length, max: TITRE_MAX }}
                  erreur={erreurs.titre}
                />
                {dernierRejoint && <RattachementReussi ticket={dernierRejoint} />}
                {/* Description guidée (cadrage 9.9) : trois questions au lieu d'un champ libre */}
                <TextArea
                  libelle="Que se passe-t-il ?"
                  obligatoire
                  grand
                  value={champs.probleme}
                  onChange={modifier('probleme')}
                  erreur={erreurs.probleme}
                />
                <TextField
                  libelle="Depuis quand ?"
                  obligatoire
                  grand
                  placeholder="Ce matin, depuis la mise à jour d’hier…"
                  value={champs.depuis}
                  onChange={modifier('depuis')}
                  erreur={erreurs.depuis}
                />
                <TextField
                  libelle="Quel message d’erreur ?"
                  facultatif
                  grand
                  value={champs.messageErreur}
                  onChange={modifier('messageErreur')}
                />

                {erreurServices ? (
                  <ErrorState
                    titre="Impossible de charger les services"
                    onReessayer={rechargerServices}
                  />
                ) : services === null ? (
                  <div className={styles.squelettesServices} aria-label="Chargement des services">
                    {Array.from({ length: 6 }, (_, index) => (
                      <Skeleton key={index} hauteur={44} />
                    ))}
                  </div>
                ) : (
                  <ChoiceGroup
                    compacte
                    question="Service concerné"
                    obligatoire
                    options={services.map((s) => ({
                      valeur: s._id,
                      titre: s.nom,
                      icone: iconeService(s.nom),
                    }))}
                    valeur={champs.service}
                    onChange={(id) => changerChamp('service', id)}
                    erreur={erreurs.service}
                  />
                )}
                {/* Région annoncée au lecteur d'écran dès que le bandeau apparaît ou change */}
                {!support && (
                  <div className={styles.regionPerturbation} aria-live="polite">
                    {perturbation && (
                      <BandeauPerturbation
                        service={perturbation}
                        rejoint={idSuivi && rejoints[idSuivi]}
                        rattachement={rattachement?.id === idSuivi ? rattachement : null}
                        onRejoindre={() => rejoindre(perturbation.ticketSuivi, false)}
                      />
                    )}
                  </div>
                )}

                {!support && (
                  <PersonnesEnCopie personnes={personnesEnCopie} onChange={setPersonnesEnCopie} />
                )}
                <PiecesJointesCreation fichiers={piecesJointes} onChange={setPiecesJointes} />
                <div className={styles.pied}>
                  <Button variante="secondaire" onClick={() => navigate(pageParente.chemin)}>
                    Annuler
                  </Button>
                  <Button type="submit" iconeApres={ArrowRight}>
                    Continuer
                  </Button>
                </div>
              </form>
            ) : (
              <form className={styles.formulaire} onSubmit={creer} noValidate>
                {(nombreErreurs > 0 || erreurServeur) && (
                  <BandeauErreurs
                    nombre={nombreErreurs}
                    message={erreurServeur}
                    refBandeau={refBandeau}
                  />
                )}
                <ChoiceGroup
                  question="Qui est touché ?"
                  obligatoire
                  options={OPTIONS_IMPACT}
                  valeur={reponses.impact}
                  onChange={(impact) => changerReponse('impact', impact)}
                  erreur={erreurs.impact}
                />
                <ChoiceGroup
                  question="Pouvez-vous continuer à travailler ?"
                  obligatoire
                  options={OPTIONS_URGENCE}
                  valeur={reponses.urgence}
                  onChange={(urgence) => changerReponse('urgence', urgence)}
                  erreur={erreurs.urgence}
                />
                <DelayEstimate estimation={estimationAffichee} />
                <div className={`${styles.pied} ${styles.piedEtape2}`}>
                  <Button
                    variante="secondaire"
                    icone={ArrowLeft}
                    disabled={envoi}
                    onClick={() => {
                      setErreurs({});
                      setErreurServeur(null);
                      setEtape(1);
                    }}
                  >
                    Retour
                  </Button>
                  <Button type="submit" chargement={envoi && 'Création…'}>
                    Créer le ticket
                  </Button>
                </div>
              </form>
            )}

            <aside className={styles.colonneDroite}>
              {etape === 1 ? (
                <>
                  {!support && (
                    <DuplicatePanel
                      recherche={similaires?.titre}
                      etat={etatDoublons}
                      suggestions={similaires?.suggestions}
                      rejoints={rejoints}
                      rattachement={rattachement}
                      onRejoindre={rejoindre}
                      onReessayer={() => setEssaiRecherche((n) => n + 1)}
                    />
                  )}
                  <div className={styles.encart}>
                    <Info size={18} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
                    {/* Texte de la fiche complété pour les données personnelles (cadrage 9.3 et 9.9,
                      VIGIE-15 : le titre peut être proposé à d'autres demandeurs), à valider */}
                    <p>
                      N’indiquez jamais de mot de passe dans un ticket. Le support ne vous le
                      demandera pas. Évitez aussi les données personnelles (santé, coordonnées d’un
                      tiers…) dans le titre et la description.
                    </p>
                  </div>
                </>
              ) : (
                <section className={styles.recapitulatif} aria-labelledby="recapitulatif">
                  <div className={styles.recapEntete}>
                    <h2 id="recapitulatif" className="text-heading-md">
                      Récapitulatif
                    </h2>
                    <button
                      type="button"
                      className={styles.lienModifier}
                      onClick={() => setEtape(1)}
                    >
                      <PenLine size={15} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
                      Modifier
                    </button>
                  </div>
                  <dl className={styles.rubriques}>
                    {support && (
                      <>
                        <dt>Demandeur</dt>
                        <dd>
                          {champs.demandeur.prenom} {champs.demandeur.nom}
                        </dd>
                        <dt>Canal</dt>
                        <dd>{LIBELLES_CANAL[champs.canal]}</dd>
                      </>
                    )}
                    <dt>Titre</dt>
                    <dd className={styles.recapTitre}>{champs.titre}</dd>
                    <dt>Service</dt>
                    <dd className={styles.recapService}>
                      {service && <NomService nom={service.nom} />}
                    </dd>
                    <dt>Description</dt>
                    <dd className={styles.recapDescription}>{champs.probleme}</dd>
                    {!support && personnesEnCopie.length > 0 && (
                      <>
                        <dt>Personnes en copie</dt>
                        <dd>
                          {personnesEnCopie
                            .map((personne) =>
                              [personne.prenom, personne.nom].filter(Boolean).join(' '),
                            )
                            .join(', ')}
                        </dd>
                      </>
                    )}
                    {/* Fiche 03 : chaque pièce jointe en ligne bordée Sable, rayon 10 */}
                    {piecesJointes.length > 0 && (
                      <>
                        <dt>Pièces jointes</dt>
                        <dd>
                          <ul className={styles.recapFichiers}>
                            {piecesJointes.map((fichier, index) => (
                              <li key={`${fichier.name}-${fichier.size}-${index}`}>
                                <Paperclip size={16} strokeWidth={TRAIT_ICONE} aria-hidden="true" />
                                <span className={styles.recapNomFichier}>{fichier.name}</span>
                                <span className="text-body-sm texte-secondaire">
                                  · {formaterTaille(fichier.size)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </dd>
                      </>
                    )}
                  </dl>
                  <p className={styles.note}>
                    La priorité n’est pas à choisir : elle est calculée à partir de l’impact et de
                    l’urgence.
                  </p>
                </section>
              )}
            </aside>
          </div>
        )}
      </div>
    </>
  );
}
