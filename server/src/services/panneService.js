import mongoose from 'mongoose';
import { config } from '../config/env.js';
import { ETATS_SERVICE, NOM_SERVICE_AUTRE } from '../models/constantes.js';
import { Service, Ticket } from '../models/index.js';
import { COLLATION_NOM } from '../models/Service.js';
import { emettre, emettreATous, ROOM_SUPPORT } from '../socket/index.js';
import { ErreurHttp } from '../utils/ErreurHttp.js';
import { notifierEtatService } from './notificationService.js';
import { formaterNumero } from './numeroService.js';
import { STATUTS_CLOS } from './statutService.js';
import { filtreTicketsVisibles, peutVoirTicket } from './visibiliteService.js';

// Panne collective et état des services (VIGIE-42, cadrage 9.8).
// La détection alerte, un humain confirme, puis les clients sont prévenus (décision du 19/11) :
// 1. une rafale de tickets sur un même service alerte seulement le support (« Panne probable ») ;
// 2. un GESTIONNAIRE ou un ADMIN confirme avec un message public : le service passe PERTURBE ;
// 3. tant qu'il est perturbé, le formulaire de création affiche le message et propose « Je suis
//    aussi concerné » (route de VIGIE-15), et l'écran « État des services » le montre à tous.

const PERTURBE = 'PERTURBE';
const OPERATIONNEL = 'OPERATIONNEL';
// Même limite que les autres textes courts (motif, cause, solution)
const MESSAGE_MAX = 500;
// Incidents affichés par ligne de l'écran « État des services » ; les autres sont comptés
export const INCIDENTS_MAX = 3;

// Début de la fenêtre de détection : les tickets créés depuis cette date comptent.
// La fenêtre « glisse » : elle est recalculée à chaque appel à partir de maintenant.
export function debutFenetre(maintenant, minutes = config.panne.fenetreMinutes) {
  return new Date(maintenant.getTime() - minutes * 60 * 1000);
}

// Services surveillés : actifs, sauf « Autre / je ne sais pas » (le client l'a choisi faute de
// savoir : 5 tickets « Autre » ne disent rien d'une panne commune)
export function filtreServicesSurveilles(serviceId) {
  return {
    actif: true,
    nom: { $ne: NOM_SERVICE_AUTRE },
    ...(serviceId && { _id: serviceId }),
  };
}

// Aggregation Pipeline de la détection (index { service, createdAt } du modèle Ticket) :
// tickets récents et encore ouverts de ces services, regroupés par service, puis seuil.
// `idsServices` : des ObjectId (une agrégation ne convertit pas les textes comme find()).
export function pipelineDetection(idsServices, depuis, seuil = config.panne.seuilTickets) {
  return [
    {
      $match: {
        service: { $in: idsServices },
        createdAt: { $gte: depuis },
        statut: { $nin: STATUTS_CLOS },
      },
    },
    {
      $group: {
        _id: '$service',
        tickets: { $sum: 1 },
        // Heure du premier ticket de la rafale
        debut: { $min: '$createdAt' },
      },
    },
    { $match: { tickets: { $gte: seuil } } },
    { $sort: { tickets: -1 } },
  ];
}

// Pannes probables en ce moment (tous les services surveillés, ou un seul). Ne renvoie ni titre, ni
// description, ni demandeur : seulement le service, le nombre de tickets et l'heure du premier.
// Les modèles s'injectent pour tester sans base de données.
export async function detecterPannes({
  serviceId,
  maintenant = new Date(),
  modeles = { Service, Ticket },
} = {}) {
  const services = await modeles.Service.find(filtreServicesSurveilles(serviceId))
    .select('nom etat')
    .lean();
  if (!services.length) return [];
  const groupes = await modeles.Ticket.aggregate(
    pipelineDetection(
      services.map((service) => service._id),
      debutFenetre(maintenant),
    ),
  );
  const parId = new Map(services.map((service) => [String(service._id), service]));
  return groupes
    .filter((groupe) => parId.has(String(groupe._id)))
    .map((groupe) => {
      const service = parId.get(String(groupe._id));
      return {
        service: { _id: String(service._id), nom: service.nom },
        // Service créé avant VIGIE-42 : pas d'état en base, il est opérationnel
        etat: service.etat ?? OPERATIONNEL,
        tickets: groupe.tickets,
        debut: groupe.debut,
        fenetreMinutes: config.panne.fenetreMinutes,
      };
    });
}

// Alerte envoyée au support : l'état du service ne sert qu'au tri, il n'est pas affiché
function versAlerte(panne) {
  return {
    service: panne.service,
    tickets: panne.tickets,
    debut: panne.debut,
    fenetreMinutes: panne.fenetreMinutes,
  };
}

// Alertes de « À traiter » : les pannes probables pas encore confirmées. Une fois le service
// déclaré perturbé, l'alerte a été traitée : elle disparaît.
export async function pannesProbables(options) {
  const pannes = await detecterPannes(options);
  return pannes.filter((panne) => panne.etat !== PERTURBE).map(versAlerte);
}

// Appelée à chaque création de ticket : si son service vient d'atteindre le seuil, le support est
// alerté en direct (room support). Pas d'alerte en boucle : l'écriture conditionnelle de
// alertePanneLe ne réussit qu'une fois par fenêtre de détection, même si deux tickets arrivent en
// même temps ; ni d'alerte pour un service déjà déclaré perturbé.
export async function alerterSiRafale(
  serviceId,
  { maintenant = new Date(), modeles = { Service, Ticket }, diffuser = emettre } = {},
) {
  const [panne] = await detecterPannes({ serviceId, maintenant, modeles });
  if (!panne || panne.etat === PERTURBE) return null;
  const { modifiedCount } = await modeles.Service.updateOne(
    {
      _id: serviceId,
      etat: { $ne: PERTURBE },
      // null trouve aussi un service qui n'a pas encore ce champ en base
      $or: [{ alertePanneLe: null }, { alertePanneLe: { $lt: debutFenetre(maintenant) } }],
    },
    { $set: { alertePanneLe: maintenant } },
  );
  if (!modifiedCount) return null;
  const alerte = versAlerte(panne);
  // « Panne probable : Messagerie, 7 tickets en 30 min » (bandeau de « À traiter »)
  diffuser(ROOM_SUPPORT, 'panne:detectee', alerte);
  return alerte;
}

// Changement d'état (GESTIONNAIRE, ADMIN) ----------------------------------------------------------

// Vérifie le corps de la requête. Pure. Le message public est obligatoire dans les deux sens :
// il explique la perturbation, puis le rétablissement (fiche 10).
export function verifierChangementEtat(donnees) {
  if (!donnees || typeof donnees !== 'object' || Array.isArray(donnees)) {
    throw new ErreurHttp(400, 'Données invalides');
  }
  if (!ETATS_SERVICE.includes(donnees.etat)) {
    throw new ErreurHttp(400, 'État de service invalide');
  }
  if (donnees.message !== undefined && typeof donnees.message !== 'string') {
    throw new ErreurHttp(400, 'Message public : texte attendu');
  }
  const message = (donnees.message ?? '').trim();
  if (!message) {
    throw new ErreurHttp(400, 'Le message public est obligatoire');
  }
  if (message.length > MESSAGE_MAX) {
    throw new ErreurHttp(400, `Message public : ${MESSAGE_MAX} caractères au maximum`);
  }
  return { etat: donnees.etat, message };
}

// Écriture du changement, en une seule opération. Pure. L'état attendu est dans le filtre
// (CONTRIBUTING, Requêtes MongoDB) : deux gestionnaires qui signalent la même perturbation en même
// temps ne l'écrivent pas deux fois, le second reçoit 409. Un service sans champ « etat » en base
// est opérationnel : d'où { $ne: PERTURBE } plutôt que OPERATIONNEL pour signaler une perturbation.
export function preparerChangementEtat(id, { etat, message }, utilisateur, maintenant) {
  return {
    filtre: {
      _id: id,
      actif: true,
      nom: { $ne: NOM_SERVICE_AUTRE },
      etat: etat === PERTURBE ? { $ne: PERTURBE } : PERTURBE,
    },
    miseAJour: {
      $set: { etat, etatMessage: message, etatDepuis: maintenant, etatPar: utilisateur.id },
    },
  };
}

// Pourquoi l'écriture conditionnelle n'a rien trouvé. Pure : service relu (ou null) et état voulu.
export function expliquerRefus(service, etat) {
  if (!service) {
    throw new ErreurHttp(404, 'Service introuvable');
  }
  if (service.nom === NOM_SERVICE_AUTRE) {
    throw new ErreurHttp(400, 'Le service « Autre / je ne sais pas » n’a pas d’état');
  }
  if (!service.actif) {
    throw new ErreurHttp(400, 'Ce service est désactivé');
  }
  throw new ErreurHttp(
    409,
    etat === PERTURBE
      ? 'Ce service est déjà signalé comme perturbé'
      : 'Ce service est déjà opérationnel',
  );
}

// « Signaler une perturbation » / « Déclarer rétabli ». Tous les connectés sont prévenus
// (service:etat, sans le message : chacun relit l'API), puis les clients reçoivent une
// notification dans la cloche (décision du 10/12).
export async function changerEtatService(
  id,
  donnees,
  utilisateur,
  {
    maintenant = new Date(),
    modeles = { Service },
    diffuser = emettreATous,
    notifier = notifierEtatService,
  } = {},
) {
  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new ErreurHttp(404, 'Service introuvable');
  }
  const changement = verifierChangementEtat(donnees);
  const { filtre, miseAJour } = preparerChangementEtat(id, changement, utilisateur, maintenant);
  const service = await modeles.Service.findOneAndUpdate(filtre, miseAJour, {
    returnDocument: 'after',
  })
    .select('nom etat etatMessage etatDepuis')
    .lean();
  if (!service) {
    const actuel = await modeles.Service.findById(id).select('nom actif etat').lean();
    expliquerRefus(actuel, changement.etat);
  }
  diffuser('service:etat', { _id: String(service._id), etat: service.etat });
  // Le changement est enregistré : une panne de notification ne doit pas le faire échouer
  try {
    await notifier({
      _id: service._id,
      nom: service.nom,
      etat: service.etat,
      message: service.etatMessage,
    });
  } catch (err) {
    console.error('Notification de l’état du service impossible :', err);
  }
  return {
    _id: String(service._id),
    nom: service.nom,
    etat: service.etat,
    message: service.etatMessage,
    depuis: service.etatDepuis,
  };
}

// Lecture de l'état des services (tous les connectés) ----------------------------------------------

// Ticket à rejoindre par « Je suis aussi concerné » : le plus ancien encore ouvert du service, parmi
// ceux créés depuis le début de la perturbation (moins une fenêtre de détection, pour inclure la
// rafale qui l'a fait déclarer). Un vieux ticket isolé sur ce service n'est pas la panne en cours.
export function filtreTicketSuivi(service, fenetreMinutes = config.panne.fenetreMinutes) {
  return {
    service: service._id,
    statut: { $nin: STATUTS_CLOS },
    createdAt: { $gte: debutFenetre(new Date(service.etatDepuis), fenetreMinutes) },
  };
}

// Une ligne de l'écran « État des services ». Pure.
// - incidents : tickets ouverts du service que cet utilisateur voit (filtreTicketsVisibles en amont) :
//   un CLIENT ne voit que les siens, jamais le titre du ticket d'un autre ;
// - ticketSuivi : seulement pour un service perturbé : l'identifiant et le nombre de personnes
//   concernées (comme les suggestions de VIGIE-15) ; ni titre, ni description, ni demandeur.
export function versLigneEtat(service, incidents, ticketSuivi, utilisateur) {
  const etat = service.etat ?? OPERATIONNEL;
  return {
    _id: String(service._id),
    nom: service.nom,
    domaine: service.domaine,
    etat,
    message: service.etatMessage ?? null,
    // Jamais changé : l'état date de la création du service (« depuis le 14 nov. »)
    depuis: service.etatDepuis ?? service.createdAt ?? null,
    par: service.etatPar ? { prenom: service.etatPar.prenom, nom: service.etatPar.nom } : null,
    // Tickets de la panne confirmée (fiche et listes du support, décision du 10/12) : ceux créés
    // depuis cette date, la même que pour le ticket à rejoindre (filtreTicketSuivi)
    debutIncidents:
      etat === PERTURBE && service.etatDepuis ? debutFenetre(new Date(service.etatDepuis)) : null,
    incidents: incidents.slice(0, INCIDENTS_MAX).map((ticket) => ({
      _id: String(ticket._id),
      reference: formaterNumero(ticket.numero),
      titre: ticket.titre,
    })),
    nbIncidents: incidents.length,
    // concernes : demandeur et suiveurs, comme « Je suis aussi concerné » de VIGIE-15 (un nombre,
    // jamais de nom ; décision du 10/12, cadrage 9.8)
    ticketSuivi:
      etat === PERTURBE && ticketSuivi
        ? {
            _id: String(ticketSuivi._id),
            dejaConcerne: peutVoirTicket(utilisateur, ticketSuivi),
            concernes: 1 + (ticketSuivi.suiveurs?.length ?? 0),
          }
        : null,
  };
}

// Écran « État des services » (fiche 10), carte de « Mes demandes » (fiche 02) et bandeau du
// formulaire de création (fiche 03). Services actifs, sans « Autre », par ordre alphabétique.
export async function listerEtatServices(utilisateur, modeles = { Service, Ticket }) {
  const services = await modeles.Service.find(filtreServicesSurveilles())
    .select('nom domaine etat etatMessage etatDepuis etatPar createdAt')
    .populate('etatPar', 'prenom nom')
    .collation(COLLATION_NOM)
    .sort({ nom: 1 })
    .lean();
  if (!services.length) return [];

  // Tickets ouverts visibles, les plus récents d'abord : une seule requête pour tous les services
  const ouverts = await modeles.Ticket.find({
    ...filtreTicketsVisibles(utilisateur),
    service: { $in: services.map((service) => service._id) },
    statut: { $nin: STATUTS_CLOS },
  })
    .select('numero titre service')
    .sort({ createdAt: -1 })
    .lean();

  const lignes = [];
  for (const service of services) {
    const incidents = ouverts.filter((ticket) => String(ticket.service) === String(service._id));
    // Une requête par service perturbé seulement (il y en a rarement plus d'un ou deux)
    const ticketSuivi =
      service.etat === PERTURBE && service.etatDepuis
        ? await modeles.Ticket.findOne(filtreTicketSuivi(service))
            .select('demandeur suiveurs enCopie')
            .sort({ createdAt: 1 })
            .lean()
        : null;
    lignes.push(versLigneEtat(service, incidents, ticketSuivi, utilisateur));
  }
  return lignes;
}
