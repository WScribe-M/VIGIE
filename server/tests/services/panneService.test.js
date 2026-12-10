import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import mongoose from 'mongoose';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const { config } = await import('../../src/config/env.js');
const {
  alerterSiRafale,
  changerEtatService,
  debutFenetre,
  detecterPannes,
  expliquerRefus,
  filtreServicesSurveilles,
  filtreTicketSuivi,
  INCIDENTS_MAX,
  listerEtatServices,
  pannesProbables,
  pipelineDetection,
  preparerChangementEtat,
  verifierChangementEtat,
  versLigneEtat,
} = await import('../../src/services/panneService.js');

const { ObjectId } = mongoose.Types;
const MAINTENANT = new Date('2026-11-17T10:30:00Z');
const minutesAvant = (minutes) => new Date(MAINTENANT.getTime() - minutes * 60 * 1000);

const MESSAGERIE = { _id: new ObjectId(), nom: 'Messagerie', etat: 'OPERATIONNEL' };
const VPN = { _id: new ObjectId(), nom: 'VPN' }; // créé avant VIGIE-42 : pas de champ etat
const CLIENT = { id: String(new ObjectId()), role: 'CLIENT' };
const GESTIONNAIRE = { id: String(new ObjectId()), role: 'GESTIONNAIRE' };

// Simule les chaînes find().select().populate().collation().sort().lean() de Mongoose
function requete(resultat) {
  const chaine = {
    select: () => chaine,
    populate: () => chaine,
    collation: () => chaine,
    sort: () => chaine,
    lean: async () => resultat,
  };
  return chaine;
}

// Exécute en mémoire le pipeline de détection, comme MongoDB le ferait : on teste ainsi la règle
// (fenêtre, statuts, seuil) sans base de données.
function executerPipeline(pipeline, tickets) {
  const [{ $match: filtre }, { $group }, { $match: seuil }] = pipeline;
  const retenus = tickets.filter(
    (ticket) =>
      filtre.service.$in.some((id) => String(id) === String(ticket.service)) &&
      ticket.createdAt >= filtre.createdAt.$gte &&
      !filtre.statut.$nin.includes(ticket.statut),
  );
  assert.equal($group._id, '$service');
  const groupes = new Map();
  for (const ticket of retenus) {
    const cle = String(ticket.service);
    const groupe = groupes.get(cle) ?? { _id: ticket.service, tickets: 0, debut: ticket.createdAt };
    groupe.tickets += 1;
    if (ticket.createdAt < groupe.debut) groupe.debut = ticket.createdAt;
    groupes.set(cle, groupe);
  }
  return [...groupes.values()].filter((groupe) => groupe.tickets >= seuil.tickets.$gte);
}

// Modèles factices : services surveillés et tickets en mémoire
function modeles({ services = [MESSAGERIE, VPN], tickets = [], modifiedCount = 1 } = {}) {
  const appels = { find: [], updateOne: [] };
  return {
    appels,
    Service: {
      find(filtre) {
        appels.find.push(filtre);
        return requete(services);
      },
      async updateOne(filtre, miseAJour) {
        appels.updateOne.push({ filtre, miseAJour });
        return { modifiedCount };
      },
    },
    Ticket: { aggregate: async (pipeline) => executerPipeline(pipeline, tickets) },
  };
}

// n tickets sur un service, créés il y a `minutes` minutes
const tickets = (n, service, minutes, statut = 'NOUVEAU') =>
  Array.from({ length: n }, () => ({
    service: service._id,
    createdAt: minutesAvant(minutes),
    statut,
  }));

describe('détection d’une panne probable (VIGIE-42)', () => {
  it('les valeurs par défaut sont 5 tickets en 30 minutes (.env)', () => {
    assert.equal(config.panne.seuilTickets, 5);
    assert.equal(config.panne.fenetreMinutes, 30);
  });

  it('détecte une panne à partir du seuil, pas en dessous', async () => {
    const atteint = await detecterPannes({
      maintenant: MAINTENANT,
      modeles: modeles({ tickets: [...tickets(5, MESSAGERIE, 10), ...tickets(4, VPN, 10)] }),
    });
    assert.equal(atteint.length, 1);
    assert.equal(atteint[0].service.nom, 'Messagerie');
    assert.equal(atteint[0].tickets, 5);
    assert.equal(atteint[0].fenetreMinutes, 30);
  });

  it('fenêtre glissante : seuls les tickets des 30 dernières minutes comptent', async () => {
    const lot = [...tickets(3, MESSAGERIE, 45), ...tickets(4, MESSAGERIE, 20)];
    assert.deepEqual(
      await detecterPannes({ maintenant: MAINTENANT, modeles: modeles({ tickets: lot }) }),
      [],
    );
    // Dix minutes plus tôt, les trois premiers tickets étaient encore dans la fenêtre
    const plusTot = new Date(MAINTENANT.getTime() - 20 * 60 * 1000);
    const avant = await detecterPannes({ maintenant: plusTot, modeles: modeles({ tickets: lot }) });
    assert.equal(avant.length, 1);
    assert.equal(avant[0].tickets, 7);
    assert.deepEqual(avant[0].debut, minutesAvant(45));
    assert.deepEqual(debutFenetre(MAINTENANT), minutesAvant(30));
  });

  it('ignore les tickets terminés ou abandonnés', async () => {
    const lot = [
      ...tickets(3, MESSAGERIE, 5),
      ...tickets(1, MESSAGERIE, 5, 'TERMINE'),
      ...tickets(1, MESSAGERIE, 5, 'ABANDONNE'),
      ...tickets(1, MESSAGERIE, 5, 'EN_ATTENTE_DEMANDEUR'),
    ];
    assert.deepEqual(
      await detecterPannes({ maintenant: MAINTENANT, modeles: modeles({ tickets: lot }) }),
      [],
    );
  });

  it('ne surveille que les services actifs, sans « Autre / je ne sais pas »', async () => {
    assert.deepEqual(filtreServicesSurveilles(), {
      actif: true,
      nom: { $ne: 'Autre / je ne sais pas' },
    });
    const faux = modeles({ services: [] });
    assert.deepEqual(await detecterPannes({ maintenant: MAINTENANT, modeles: faux }), []);
    assert.equal(faux.appels.find[0].actif, true);
    // Un ticket d'un service non surveillé (« Autre », inactif) n'est jamais compté
    const autre = { _id: new ObjectId(), nom: 'Autre / je ne sais pas' };
    const lot = tickets(8, autre, 5);
    assert.deepEqual(
      await detecterPannes({ maintenant: MAINTENANT, modeles: modeles({ tickets: lot }) }),
      [],
    );
  });

  it('le pipeline filtre sur la fenêtre, les statuts ouverts et le seuil', () => {
    const depuis = minutesAvant(30);
    const [match, , seuil] = pipelineDetection([MESSAGERIE._id], depuis, 5);
    assert.deepEqual(match.$match.createdAt, { $gte: depuis });
    assert.deepEqual(match.$match.statut, { $nin: ['TERMINE', 'ABANDONNE'] });
    assert.deepEqual(seuil.$match, { tickets: { $gte: 5 } });
  });

  it('ne renvoie aucun champ sensible (ni titre, ni description, ni demandeur)', async () => {
    const lot = tickets(6, MESSAGERIE, 5).map((ticket) => ({
      ...ticket,
      titre: 'Secret',
      demandeur: new ObjectId(),
    }));
    const [panne] = await pannesProbables({
      maintenant: MAINTENANT,
      modeles: modeles({ tickets: lot }),
    });
    assert.deepEqual(Object.keys(panne).sort(), ['debut', 'fenetreMinutes', 'service', 'tickets']);
    assert.deepEqual(Object.keys(panne.service).sort(), ['_id', 'nom']);
  });

  it('une panne déjà confirmée (service perturbé) n’est plus une alerte', async () => {
    const perturbee = { ...MESSAGERIE, etat: 'PERTURBE' };
    const faux = modeles({ services: [perturbee], tickets: tickets(6, perturbee, 5) });
    assert.deepEqual(await pannesProbables({ maintenant: MAINTENANT, modeles: faux }), []);
  });
});

describe('alerte du support à la création d’un ticket', () => {
  it('alerte la room support une seule fois par fenêtre', async () => {
    const faux = modeles({ tickets: tickets(5, MESSAGERIE, 2) });
    const emis = [];
    const alerte = await alerterSiRafale(MESSAGERIE._id, {
      maintenant: MAINTENANT,
      modeles: faux,
      diffuser: (room, evenement, donnees) => emis.push({ room, evenement, donnees }),
    });
    assert.equal(alerte.tickets, 5);
    assert.equal(emis.length, 1);
    assert.equal(emis[0].room, 'support');
    assert.equal(emis[0].evenement, 'panne:detectee');
    // L'écriture conditionnelle n'aboutit que si aucune alerte n'a été envoyée dans la fenêtre
    const { filtre } = faux.appels.updateOne[0];
    assert.deepEqual(filtre.etat, { $ne: 'PERTURBE' });
    assert.deepEqual(filtre.$or, [
      { alertePanneLe: null },
      { alertePanneLe: { $lt: minutesAvant(30) } },
    ]);
  });

  it('n’alerte pas de nouveau pendant la même rafale', async () => {
    const emis = [];
    const alerte = await alerterSiRafale(MESSAGERIE._id, {
      maintenant: MAINTENANT,
      modeles: modeles({ tickets: tickets(6, MESSAGERIE, 2), modifiedCount: 0 }),
      diffuser: (...args) => emis.push(args),
    });
    assert.equal(alerte, null);
    assert.equal(emis.length, 0);
  });

  it('n’alerte pas sous le seuil', async () => {
    const faux = modeles({ tickets: tickets(4, MESSAGERIE, 2) });
    const emis = [];
    await alerterSiRafale(MESSAGERIE._id, {
      maintenant: MAINTENANT,
      modeles: faux,
      diffuser: (...args) => emis.push(args),
    });
    assert.equal(emis.length, 0);
    assert.equal(faux.appels.updateOne.length, 0);
  });
});

describe('changement d’état d’un service', () => {
  it('le message public est obligatoire, dans les deux sens', () => {
    for (const etat of ['PERTURBE', 'OPERATIONNEL']) {
      for (const message of [undefined, '', '   ']) {
        assert.throws(() => verifierChangementEtat({ etat, message }), {
          status: 400,
          message: 'Le message public est obligatoire',
        });
      }
    }
    assert.throws(() => verifierChangementEtat({ etat: 'PERTURBE', message: 'x'.repeat(501) }), {
      status: 400,
    });
    assert.throws(() => verifierChangementEtat({ etat: 'EN_PANNE', message: 'Coupure' }), {
      status: 400,
      message: 'État de service invalide',
    });
    assert.deepEqual(verifierChangementEtat({ etat: 'PERTURBE', message: '  Coupure  ' }), {
      etat: 'PERTURBE',
      message: 'Coupure',
    });
  });

  it('l’état attendu est dans le filtre (atomique)', () => {
    const { filtre, miseAJour } = preparerChangementEtat(
      'id',
      { etat: 'PERTURBE', message: 'Coupure' },
      GESTIONNAIRE,
      MAINTENANT,
    );
    // Un service sans champ etat (avant VIGIE-42) est opérationnel : $ne le trouve aussi
    assert.deepEqual(filtre.etat, { $ne: 'PERTURBE' });
    assert.equal(filtre.actif, true);
    assert.deepEqual(filtre.nom, { $ne: 'Autre / je ne sais pas' });
    assert.deepEqual(miseAJour.$set, {
      etat: 'PERTURBE',
      etatMessage: 'Coupure',
      etatDepuis: MAINTENANT,
      etatPar: GESTIONNAIRE.id,
    });
    const retour = preparerChangementEtat(
      'id',
      { etat: 'OPERATIONNEL', message: 'Rétabli' },
      GESTIONNAIRE,
      MAINTENANT,
    );
    assert.equal(retour.filtre.etat, 'PERTURBE');
  });

  it('explique le refus : 404, 400 (Autre, désactivé) ou 409 (déjà dans cet état)', () => {
    assert.throws(() => expliquerRefus(null, 'PERTURBE'), { status: 404 });
    assert.throws(() => expliquerRefus({ nom: 'Autre / je ne sais pas', actif: true }), {
      status: 400,
    });
    assert.throws(() => expliquerRefus({ nom: 'VPN', actif: false }, 'PERTURBE'), {
      status: 400,
      message: 'Ce service est désactivé',
    });
    assert.throws(() => expliquerRefus({ nom: 'VPN', actif: true }, 'PERTURBE'), {
      status: 409,
      message: 'Ce service est déjà signalé comme perturbé',
    });
    assert.throws(() => expliquerRefus({ nom: 'VPN', actif: true }, 'OPERATIONNEL'), {
      status: 409,
      message: 'Ce service est déjà opérationnel',
    });
  });

  it('enregistre, prévient tous les connectés sans le message, puis notifie les clients', async () => {
    const emis = [];
    const notifies = [];
    const Service = {
      findOneAndUpdate: () =>
        requete({ _id: VPN._id, nom: 'VPN', etat: 'PERTURBE', etatMessage: 'Coupure' }),
    };
    const resultat = await changerEtatService(
      String(VPN._id),
      { etat: 'PERTURBE', message: 'Coupure' },
      GESTIONNAIRE,
      {
        maintenant: MAINTENANT,
        modeles: { Service },
        diffuser: (...args) => emis.push(args),
        notifier: async (service) => notifies.push(service),
      },
    );
    assert.equal(resultat.etat, 'PERTURBE');
    assert.deepEqual(emis, [['service:etat', { _id: String(VPN._id), etat: 'PERTURBE' }]]);
    assert.deepEqual(notifies, [
      { _id: VPN._id, nom: 'VPN', etat: 'PERTURBE', message: 'Coupure' },
    ]);
  });

  it('une panne de notification ne fait pas échouer le changement d’état', async () => {
    const Service = {
      findOneAndUpdate: () =>
        requete({ _id: VPN._id, nom: 'VPN', etat: 'OPERATIONNEL', etatMessage: 'Rétabli' }),
    };
    const erreur = console.error;
    console.error = () => {};
    try {
      const resultat = await changerEtatService(
        String(VPN._id),
        { etat: 'OPERATIONNEL', message: 'Rétabli' },
        GESTIONNAIRE,
        {
          modeles: { Service },
          diffuser: () => {},
          notifier: async () => {
            throw new Error('base indisponible');
          },
        },
      );
      assert.equal(resultat.etat, 'OPERATIONNEL');
    } finally {
      console.error = erreur;
    }
  });

  it('409 quand un collègue a déjà fait le même changement', async () => {
    const Service = {
      findOneAndUpdate: () => requete(null),
      findById: () => requete({ nom: 'VPN', actif: true, etat: 'PERTURBE' }),
    };
    await assert.rejects(
      changerEtatService(String(VPN._id), { etat: 'PERTURBE', message: 'Coupure' }, GESTIONNAIRE, {
        modeles: { Service },
        diffuser: () => assert.fail('rien ne doit être émis'),
      }),
      { status: 409 },
    );
  });

  it('identifiant mal formé : 404, sans lire la base', async () => {
    await assert.rejects(
      changerEtatService('abc', { etat: 'PERTURBE', message: 'Coupure' }, GESTIONNAIRE, {
        modeles: {},
      }),
      { status: 404 },
    );
  });
});

describe('lecture de l’état des services', () => {
  const depuis = new Date('2026-11-17T09:40:00Z');
  const perturbe = {
    _id: VPN._id,
    nom: 'VPN',
    domaine: 'RESEAU',
    etat: 'PERTURBE',
    etatMessage: 'Coupure sur le site de Lyon',
    etatDepuis: depuis,
    etatPar: { _id: new ObjectId(), prenom: 'Mamadou', nom: 'Koné', email: 'm@vigie.fr' },
  };

  it('le ticket à rejoindre est le plus ancien ouvert depuis le début de la perturbation', () => {
    const filtre = filtreTicketSuivi(perturbe, 30);
    assert.deepEqual(filtre.statut, { $nin: ['TERMINE', 'ABANDONNE'] });
    assert.deepEqual(filtre.createdAt, { $gte: new Date('2026-11-17T09:10:00Z') });
    assert.equal(filtre.service, VPN._id);
  });

  it('une ligne ne contient que des champs publics', () => {
    const ticketSuivi = { _id: new ObjectId(), demandeur: new ObjectId(), suiveurs: [] };
    const ligne = versLigneEtat(perturbe, [], ticketSuivi, CLIENT);
    assert.deepEqual(ligne.par, { prenom: 'Mamadou', nom: 'Koné' });
    assert.deepEqual(ligne.ticketSuivi, {
      _id: String(ticketSuivi._id),
      dejaConcerne: false,
      concernes: 1,
    });
    assert.equal(ligne.message, 'Coupure sur le site de Lyon');
    assert.equal(JSON.stringify(ligne).includes(String(ticketSuivi.demandeur)), false);
  });

  it('concernes : le demandeur et les suiveurs du ticket à rejoindre, sans leurs noms', () => {
    const suiveurs = [new ObjectId(), new ObjectId()];
    const ticketSuivi = { _id: new ObjectId(), demandeur: new ObjectId(), suiveurs };
    const ligne = versLigneEtat(perturbe, [], ticketSuivi, CLIENT);
    assert.equal(ligne.ticketSuivi.concernes, 3);
    assert.equal(JSON.stringify(ligne).includes(String(suiveurs[0])), false);
  });

  it('debutIncidents : début de la perturbation moins une fenêtre, seulement si perturbé', () => {
    const ligne = versLigneEtat(perturbe, [], null, GESTIONNAIRE);
    assert.equal(ligne.debutIncidents.getTime(), depuis.getTime() - 30 * 60 * 1000);
    assert.equal(versLigneEtat(VPN, [], null, GESTIONNAIRE).debutIncidents, null);
  });

  it('dejaConcerne : le client suit déjà le ticket à rejoindre', () => {
    const ticketSuivi = { _id: new ObjectId(), demandeur: CLIENT.id, suiveurs: [] };
    assert.equal(versLigneEtat(perturbe, [], ticketSuivi, CLIENT).ticketSuivi.dejaConcerne, true);
  });

  it('pas de ticket à rejoindre pour un service opérationnel ; état par défaut', () => {
    const creation = new Date('2026-11-14T08:00:00Z');
    const ligne = versLigneEtat({ ...VPN, createdAt: creation }, [], { _id: 1 }, CLIENT);
    assert.equal(ligne.etat, 'OPERATIONNEL');
    assert.equal(ligne.ticketSuivi, null);
    assert.deepEqual(ligne.depuis, creation);
  });

  it('incidents : 3 au plus, avec la référence, et le nombre total', () => {
    const incidents = Array.from({ length: 5 }, (_, i) => ({
      _id: new ObjectId(),
      numero: 20 + i,
      titre: `Ticket ${i}`,
    }));
    const ligne = versLigneEtat(perturbe, incidents, null, GESTIONNAIRE);
    assert.equal(ligne.incidents.length, INCIDENTS_MAX);
    assert.equal(ligne.nbIncidents, 5);
    assert.deepEqual(Object.keys(ligne.incidents[0]).sort(), ['_id', 'reference', 'titre']);
    assert.equal(ligne.incidents[0].reference, 'VIG-0020');
  });

  it('un CLIENT ne lit que ses propres tickets (filtreTicketsVisibles)', async () => {
    let filtreTickets;
    const faux = {
      Service: { find: () => requete([{ ...VPN, domaine: 'RESEAU' }]) },
      Ticket: {
        find(filtre) {
          filtreTickets = filtre;
          return requete([]);
        },
      },
    };
    const lignes = await listerEtatServices(CLIENT, faux);
    assert.equal(lignes.length, 1);
    assert.deepEqual(filtreTickets.$or, [
      { demandeur: CLIENT.id },
      { suiveurs: CLIENT.id },
      { enCopie: CLIENT.id },
    ]);
    assert.deepEqual(filtreTickets.statut, { $nin: ['TERMINE', 'ABANDONNE'] });
  });
});
