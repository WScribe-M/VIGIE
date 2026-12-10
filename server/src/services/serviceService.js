import mongoose from 'mongoose';
import { ErreurHttp } from '../utils/ErreurHttp.js';
import { COLLATION_NOM, Service } from '../models/Service.js';
import { User } from '../models/User.js';
import { DOMAINES, NOM_SERVICE_AUTRE as NOM_AUTRE } from '../models/constantes.js';
import { emettre, ROOM_ADMINISTRATION } from '../socket/index.js';

// Le service « Autre » doit toujours déclencher une qualification.
const DOMAINE_A_QUALIFIER = 'A_QUALIFIER';

function verifierNom(nom) {
  if (typeof nom !== 'string' || !nom.trim()) {
    throw new ErreurHttp(400, 'Le nom du service est obligatoire');
  }

  return nom.trim();
}

function verifierDomaine(domaine) {
  if (!DOMAINES.includes(domaine)) {
    throw new ErreurHttp(400, 'Domaine technique invalide');
  }

  return domaine;
}

function verifierIdentifiant(id) {
  if (!mongoose.isValidObjectId(id)) {
    throw new ErreurHttp(400, 'Identifiant de service invalide');
  }
}

function verifierChamps(donnees, champsAutorises) {
  if (!donnees || typeof donnees !== 'object' || Array.isArray(donnees)) {
    throw new ErreurHttp(400, 'Données invalides');
  }

  const champs = Object.keys(donnees);

  if (champs.length === 0 || champs.some((champ) => !champsAutorises.includes(champ))) {
    throw new ErreurHttp(400, 'Champs du service invalides');
  }
}

function verifierServiceAutre(nom, domaine) {
  if (nom === NOM_AUTRE && domaine !== DOMAINE_A_QUALIFIER) {
    throw new ErreurHttp(400, 'Le service Autre doit conserver le domaine A_QUALIFIER');
  }
}

// Les autres administrateurs voient la liste « Services » se mettre à jour (VIGIE-60). Seul
// l'identifiant est envoyé : l'écran relit la liste par l'API.
function signaler(service) {
  emettre(ROOM_ADMINISTRATION, 'service:modifie', { _id: String(service._id) });
  return service;
}

function convertirErreurDoublon(erreur) {
  if (erreur.code === 11000) {
    throw new ErreurHttp(409, 'Un service portant ce nom existe déjà');
  }

  throw erreur;
}

// Le client ne voit que les services actifs.
// L'administrateur peut également consulter les services désactivés.
export async function listerServices({ inclureInactifs = false } = {}, modele = Service) {
  const filtre = inclureInactifs ? {} : { actif: true };

  // Liste : seulement les champs affichés, en objets simples (CONTRIBUTING, « Requêtes MongoDB »).
  // La collation trie « écran » et « imprimante » avec les autres, et pas après « VPN ».
  const services = await modele
    .find(filtre)
    // Le technicien responsable n'est utile qu'à l'administration (liste avec les inactifs)
    .select(inclureInactifs ? 'nom domaine actif technicienResponsable' : 'nom domaine actif')
    .collation(COLLATION_NOM)
    .sort({ nom: 1 })
    .lean();

  // « Autre » en dernier, pour qu’il ne devienne pas le choix par défaut du formulaire
  return services.sort((a, b) => {
    if (a.nom === NOM_AUTRE) return 1;
    if (b.nom === NOM_AUTRE) return -1;
    return 0;
  });
}

// Technicien responsable (décision du 10/12/2026) : un GESTIONNAIRE actif, ou null pour n'en avoir
// aucun. Renvoie la valeur à enregistrer.
async function verifierResponsable(valeur, modeleUser = User) {
  if (valeur === null || valeur === '') return null;
  if (!mongoose.isObjectIdOrHexString(valeur)) {
    throw new ErreurHttp(400, 'Technicien responsable invalide');
  }
  const existe = await modeleUser.exists({ _id: valeur, role: 'GESTIONNAIRE', actif: true });
  if (!existe) {
    throw new ErreurHttp(400, 'Le technicien responsable doit être un gestionnaire actif');
  }
  return valeur;
}

export async function creerService(donnees, modele = Service) {
  verifierChamps(donnees, ['nom', 'domaine', 'technicienResponsable']);

  const nom = verifierNom(donnees.nom);
  const domaine = verifierDomaine(donnees.domaine);

  verifierServiceAutre(nom, domaine);

  try {
    const service = await modele.create({
      nom,
      domaine,
      actif: true,
      // Seulement s'il est fourni : sinon la valeur par défaut du schéma (null) s'applique
      ...(donnees.technicienResponsable !== undefined && {
        technicienResponsable: await verifierResponsable(donnees.technicienResponsable),
      }),
    });
    return signaler(service);
  } catch (erreur) {
    convertirErreurDoublon(erreur);
  }
}

export async function modifierService(id, modifications, modele = Service) {
  verifierIdentifiant(id);
  verifierChamps(modifications, ['nom', 'domaine', 'actif', 'technicienResponsable']);

  const service = await modele.findById(id);

  if (!service) {
    throw new ErreurHttp(404, 'Service introuvable');
  }

  const nom = modifications.nom === undefined ? service.nom : verifierNom(modifications.nom);

  const domaine =
    modifications.domaine === undefined ? service.domaine : verifierDomaine(modifications.domaine);

  // Le service « Autre » est une valeur métier réservée.
  if (service.nom === NOM_AUTRE && nom !== NOM_AUTRE) {
    throw new ErreurHttp(400, 'Le nom du service Autre ne peut pas être modifié');
  }

  verifierServiceAutre(nom, domaine);

  if (modifications.actif !== undefined && typeof modifications.actif !== 'boolean') {
    throw new ErreurHttp(400, 'Le champ actif doit être un booléen');
  }
  // Le service « Autre » ne peut pas être désactivé.
  if (service.nom === NOM_AUTRE && modifications.actif === false) {
    throw new ErreurHttp(400, 'Le service Autre ne peut pas être désactivé');
  }
  service.nom = nom;
  service.domaine = domaine;

  if (modifications.actif !== undefined) {
    service.actif = modifications.actif;
  }
  if (modifications.technicienResponsable !== undefined) {
    service.technicienResponsable = await verifierResponsable(modifications.technicienResponsable);
  }

  try {
    return signaler(await service.save());
  } catch (erreur) {
    convertirErreurDoublon(erreur);
  }
}

// Technicien attribué automatiquement à un nouveau ticket du service (décision du 10/12/2026) :
// seulement s'il est encore un GESTIONNAIRE actif (un compte désactivé depuis ne reçoit rien).
export async function responsableDuService(serviceId, modeles = { Service, User }) {
  const service = await modeles.Service.findById(serviceId).select('technicienResponsable').lean();
  if (!service?.technicienResponsable) return null;
  const actif = await modeles.User.exists({
    _id: service.technicienResponsable,
    role: 'GESTIONNAIRE',
    actif: true,
  });
  return actif ? service.technicienResponsable : null;
}

// Cette fonction sera réutilisée par VIGIE-3 à la création du ticket.
export async function deduireDomaine(serviceId, modele = Service) {
  verifierIdentifiant(serviceId);

  const service = await modele.findById(serviceId);

  if (!service) {
    throw new ErreurHttp(404, 'Service introuvable');
  }

  if (!service.actif) {
    throw new ErreurHttp(400, 'Ce service est désactivé');
  }

  return service.domaine;
}
