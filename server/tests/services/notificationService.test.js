import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const {
  notifierAlerteSla,
  notifierChangementStatut,
  notifierCreationPourTiers,
  notifierPersonnesEnCopie,
  notifierEtatService,
  notifierRelance,
  prevenirChangementStatut,
} = await import('../../src/services/notificationService.js');

// Faux modèles : ils reproduisent la règle de MongoDB (le filtre role + actif) sur quelques comptes
const COMPTES = [
  { _id: 'g1', role: 'GESTIONNAIRE', actif: true },
  { _id: 'g2', role: 'GESTIONNAIRE', actif: true },
  { _id: 'inactif', role: 'GESTIONNAIRE', actif: false },
  { _id: 'admin', role: 'ADMIN', actif: true },
];
const correspond = (filtre) => (compte) =>
  (filtre._id === undefined || filtre._id === compte._id) &&
  compte.role === filtre.role &&
  compte.actif === filtre.actif;

function fauxModeles() {
  const enregistrees = [];
  return {
    enregistrees,
    modeles: {
      Ticket: {
        findById: () => ({
          select: () => ({
            populate: () => ({
              lean: async () => ({
                _id: 't1',
                numero: 42,
                titre: 'VPN coupé',
                prioriteFinale: 'CRITIQUE',
                statut: 'EN_COURS',
                echeanceSla: new Date(Date.now() + 30 * 60 * 1000),
                service: { nom: 'VPN' },
              }),
            }),
          }),
        }),
      },
      User: {
        findOne: (filtre) => ({
          select: () => ({ lean: async () => COMPTES.find(correspond(filtre)) ?? null }),
        }),
        find: (filtre) => ({
          select: () => ({ lean: async () => COMPTES.filter(correspond(filtre)) }),
        }),
      },
      Notification: {
        insertMany: async (documents) => {
          const avecId = documents.map((document, i) => ({ _id: `n${i}`, ...document }));
          enregistrees.push(...avecId);
          return avecId;
        },
      },
    },
  };
}

async function destinatairesPour(technicienId) {
  const { modeles, enregistrees } = fauxModeles();
  const diffusions = [];
  await notifierAlerteSla('t1', 'ORANGE', technicienId, {
    modeles,
    diffuser: (room, evenement, donnees) => diffusions.push({ room, evenement, donnees }),
  });
  return {
    destinataires: enregistrees.map((n) => n.destinataire).sort(),
    enregistrees,
    diffusions,
  };
}

describe('notifierAlerteSla : destinataires d’une alerte SLA (VIGIE-20)', () => {
  it('un technicien GESTIONNAIRE actif reçoit seul l’alerte', async () => {
    assert.deepEqual((await destinatairesPour('g1')).destinataires, ['g1']);
  });

  it('un ADMIN qui a pris le ticket ne la reçoit pas : tous les gestionnaires actifs la reçoivent', async () => {
    assert.deepEqual((await destinatairesPour('admin')).destinataires, ['g1', 'g2']);
  });

  it('un technicien désactivé ne la reçoit pas : tous les gestionnaires actifs la reçoivent', async () => {
    assert.deepEqual((await destinatairesPour('inactif')).destinataires, ['g1', 'g2']);
  });

  it('sans technicien, tous les gestionnaires actifs la reçoivent, jamais l’ADMIN', async () => {
    assert.deepEqual((await destinatairesPour(null)).destinataires, ['g1', 'g2']);
  });

  it('enregistre une notification ALERTE_SLA avec son niveau, puis l’émet dans la room de chacun', async () => {
    const { enregistrees, diffusions } = await destinatairesPour(null);
    assert.ok(enregistrees.every((n) => n.type === 'ALERTE_SLA' && n.niveau === 'ORANGE'));
    assert.ok(enregistrees.every((n) => n.ticket === 't1'));
    assert.equal(diffusions.length, 2);
    assert.ok(diffusions.every((d) => d.evenement === 'notification:nouvelle'));
    const envoyee = diffusions[0].donnees;
    assert.equal(envoyee.niveau, 'ORANGE');
    assert.equal(envoyee.ticket.reference, 'VIG-0042');
    // Temps restant à l'envoi, pour « Échéance proche · reste 30 min »
    assert.equal(envoyee.ticket.sla.niveau, 'ECHEANCE_PROCHE');
    assert.ok(envoyee.minutesParJour > 0);
  });
});

describe('notifierCreationPourTiers : le tiers est prévenu (VIGIE-14)', () => {
  it('enregistre une notification TICKET_CREE_POUR_VOUS pour le demandeur et l’émet dans sa room', async () => {
    const creees = [];
    const diffusions = [];
    const modeles = {
      Notification: {
        create: async (document) => {
          creees.push(document);
          return { _id: 'n1', ...document };
        },
      },
      Ticket: {
        findById: () => ({
          select: () => ({
            populate: () => ({
              lean: async () => ({
                _id: 't1',
                numero: 42,
                titre: 'VPN coupé',
                prioriteFinale: 'HAUTE',
                service: { nom: 'VPN' },
              }),
            }),
          }),
        }),
      },
    };
    await notifierCreationPourTiers('t1', 'demandeur-1', {
      modeles,
      diffuser: (room, evenement, donnees) => diffusions.push({ room, evenement, donnees }),
    });
    assert.deepEqual(creees, [
      { destinataire: 'demandeur-1', type: 'TICKET_CREE_POUR_VOUS', ticket: 't1' },
    ]);
    assert.equal(diffusions.length, 1);
    assert.equal(diffusions[0].room, 'user:demandeur-1');
    assert.equal(diffusions[0].evenement, 'notification:nouvelle');
    assert.equal(diffusions[0].donnees.type, 'TICKET_CREE_POUR_VOUS');
    assert.equal(diffusions[0].donnees.ticket.reference, 'VIG-0042');
  });
});

describe('notifierRelance : relance du demandeur (VIGIE-21)', () => {
  // Faux modèles : un demandeur actif et un compte désactivé ; le ticket attend une réponse
  function modelesRelance() {
    const enregistrees = [];
    const diffusions = [];
    const comptes = [
      { _id: 'client', actif: true },
      { _id: 'parti', actif: false },
    ];
    return {
      enregistrees,
      diffusions,
      diffuser: (...args) => diffusions.push(args),
      modeles: {
        Ticket: {
          findById: () => ({
            select: () => ({
              populate: () => ({
                lean: async () => ({
                  _id: 't1',
                  numero: 42,
                  titre: 'Imprimante bloquée',
                  prioriteFinale: 'MOYENNE',
                  statut: 'EN_ATTENTE_DEMANDEUR',
                  service: { nom: 'Impression' },
                }),
              }),
            }),
          }),
        },
        User: {
          findOne: (filtre) => ({
            select: () => ({
              lean: async () =>
                comptes.find((c) => c._id === filtre._id && c.actif === filtre.actif) ?? null,
            }),
          }),
        },
        Notification: {
          create: async (document) => {
            enregistrees.push(document);
            return { _id: 'n1', lu: false, date: new Date(), ...document };
          },
        },
      },
    };
  }

  it('enregistre puis émet une relance au demandeur, avec le statut du ticket', async () => {
    const { modeles, diffuser, enregistrees, diffusions } = modelesRelance();
    await notifierRelance('t1', 'client', { modeles, diffuser });
    assert.deepEqual(enregistrees, [{ destinataire: 'client', type: 'RELANCE', ticket: 't1' }]);
    const [room, evenement, notification] = diffusions[0];
    assert.equal(room, 'user:client');
    assert.equal(evenement, 'notification:nouvelle');
    assert.equal(notification.ticket.statut, 'EN_ATTENTE_DEMANDEUR');
  });

  it('ne relance pas un compte désactivé', async () => {
    const { modeles, diffuser, enregistrees, diffusions } = modelesRelance();
    await notifierRelance('t1', 'parti', { modeles, diffuser });
    assert.equal(enregistrees.length, 0);
    assert.equal(diffusions.length, 0);
  });
});

describe('notifierChangementStatut : notification d’un changement de statut (VIGIE-22)', () => {
  // Ticket : un demandeur, deux suiveurs (dont un désactivé, et le demandeur en double), une copie
  const TICKET = {
    _id: 't1',
    numero: 42,
    titre: 'VPN coupé',
    prioriteFinale: 'HAUTE',
    statut: 'EN_COURS',
    service: { nom: 'VPN' },
    demandeur: 'awa',
    suiveurs: ['lea', 'parti', 'awa'],
    enCopie: ['marc'],
  };
  const ACTIFS = ['awa', 'lea', 'marc', 'gestionnaire'];

  async function notifier(auteurId, options = {}) {
    const enregistrees = [];
    const diffusions = [];
    const modeles = {
      Ticket: {
        findById: () => ({
          select: () => ({ populate: () => ({ lean: async () => TICKET }) }),
        }),
      },
      User: {
        // Reproduit le filtre { _id: { $in }, actif: true }
        find: (filtre) => ({
          select: () => ({
            lean: async () =>
              filtre._id.$in.filter((id) => ACTIFS.includes(id)).map((_id) => ({ _id })),
          }),
        }),
      },
      Notification: {
        insertMany: async (documents) => {
          const avecId = documents.map((document, i) => ({
            _id: `n${i}`,
            lu: false,
            date: new Date(),
            ...document,
          }));
          enregistrees.push(...avecId);
          return avecId;
        },
      },
    };
    await notifierChangementStatut('t1', 'EN_ATTENTE_DEMANDEUR', auteurId, {
      ...options,
      modeles,
      diffuser: (...args) => diffusions.push(args),
    });
    return { enregistrees, diffusions };
  }

  it('prévient le demandeur, les suiveurs actifs et la copie, une fois chacun, sauf l’auteur', async () => {
    const { enregistrees, diffusions } = await notifier('gestionnaire');
    assert.deepEqual(
      enregistrees.map((n) => n.destinataire),
      ['awa', 'lea', 'marc'],
    );
    assert.ok(enregistrees.every((n) => n.type === 'CHANGEMENT_STATUT'));
    assert.deepEqual(
      diffusions.map(([room, evenement]) => `${room} ${evenement}`),
      [
        'user:awa notification:nouvelle',
        'user:lea notification:nouvelle',
        'user:marc notification:nouvelle',
      ],
    );
  });

  it('enregistre et émet le statut pris, pas le statut actuel du ticket', async () => {
    const { enregistrees, diffusions } = await notifier('gestionnaire');
    assert.equal(enregistrees[0].statut, 'EN_ATTENTE_DEMANDEUR');
    assert.equal(diffusions[0][2].ticket.statut, 'EN_ATTENTE_DEMANDEUR');
  });

  it('ne prévient pas l’auteur du changement ni un compte désactivé', async () => {
    const { enregistrees } = await notifier('awa');
    const destinataires = enregistrees.map((n) => n.destinataire);
    assert.ok(!destinataires.includes('awa'));
    assert.ok(!destinataires.includes('parti'));
  });

  it('ne prévient pas deux fois les personnes déjà prévenues du même événement', async () => {
    // Doublon : demandeur et suiveurs ont reçu « Ticket rattaché », seule la copie est prévenue
    const { enregistrees } = await notifier('gestionnaire', { exclus: ['awa', 'lea', 'parti'] });
    assert.deepEqual(
      enregistrees.map((n) => n.destinataire),
      ['marc'],
    );
  });

  it('n’enregistre rien quand personne n’est à prévenir', async () => {
    const { enregistrees, diffusions } = await notifier('gestionnaire', {
      exclus: ['awa', 'lea', 'marc'],
    });
    assert.equal(enregistrees.length, 0);
    assert.equal(diffusions.length, 0);
  });
});

describe('prevenirChangementStatut : panne de notification (VIGIE-22)', () => {
  it('ne lève pas d’erreur et envoie quand même l’e-mail', async (t) => {
    const journal = t.mock.method(console, 'error', () => {});
    const emails = [];
    await prevenirChangementStatut('t1', 'TERMINE', 'g1', {
      notifier: async () => {
        throw new Error('base indisponible');
      },
      envoyerEmails: (...args) => emails.push(args),
    });
    assert.equal(journal.mock.callCount(), 1);
    assert.deepEqual(emails, [['t1', 'g1']]);
  });
});

describe('notifierEtatService : perturbation et rétablissement d’un service (VIGIE-42)', () => {
  const COMPTES_ETAT = [
    { _id: 'c1', role: 'CLIENT', actif: true },
    { _id: 'c2', role: 'CLIENT', actif: true },
    { _id: 'c3', role: 'CLIENT', actif: false },
    { _id: 'g1', role: 'GESTIONNAIRE', actif: true },
  ];
  function modelesEtat() {
    const enregistrees = [];
    return {
      enregistrees,
      modeles: {
        User: {
          find: (filtre) => ({
            select: () => ({
              lean: async () =>
                COMPTES_ETAT.filter((c) => c.role === filtre.role && c.actif === filtre.actif),
            }),
          }),
        },
        Notification: {
          insertMany: async (docs) => {
            const avecId = docs.map((doc, i) => ({ _id: `n${i}`, lu: false, date: 'd', ...doc }));
            enregistrees.push(...avecId);
            return avecId;
          },
        },
      },
    };
  }
  const SERVICE = { _id: 's1', nom: 'Messagerie', etat: 'PERTURBE', message: 'Envoi bloqué' };

  it('prévient tous les clients actifs, jamais le support', async () => {
    const { enregistrees, modeles } = modelesEtat();
    const emis = [];
    await notifierEtatService(SERVICE, { modeles, diffuser: (...args) => emis.push(args) });
    assert.deepEqual(
      enregistrees.map((n) => n.destinataire),
      ['c1', 'c2'],
    );
    assert.equal(enregistrees[0].type, 'SERVICE_PERTURBE');
    assert.equal(enregistrees[0].message, 'Envoi bloqué');
    assert.deepEqual(
      emis.map(([room, evenement]) => [room, evenement]),
      [
        ['user:c1', 'notification:nouvelle'],
        ['user:c2', 'notification:nouvelle'],
      ],
    );
    // Forme envoyée au client : le service et le message, sans ticket
    const [, , envoyee] = emis[0];
    assert.equal(envoyee.ticket, null);
    assert.deepEqual(envoyee.service, { _id: 's1', nom: 'Messagerie' });
    assert.equal(envoyee.message, 'Envoi bloqué');
  });

  it('rétablissement : type SERVICE_RETABLI', async () => {
    const { enregistrees, modeles } = modelesEtat();
    await notifierEtatService(
      { ...SERVICE, etat: 'OPERATIONNEL' },
      { modeles, diffuser: () => {} },
    );
    assert.equal(enregistrees[0].type, 'SERVICE_RETABLI');
  });
});

describe('VIGIE-28 : notification persistante a la creation', () => {
  it('enregistre puis diffuse une notification pour chaque personne en copie', async () => {
    const messages = [];
    const documents = [];
    const modeles = {
      Ticket: {
        findById: () => ({
          select: () => ({
            populate: () => ({
              lean: async () => ({
                _id: 't1',
                numero: 42,
                titre: 'VPN',
                service: { nom: 'Informatique' },
                prioriteFinale: 'MOYENNE',
              }),
            }),
          }),
        }),
      },
      Notification: {
        insertMany: async (docs) => {
          documents.push(...docs);
          return docs.map((doc, i) => ({ ...doc, _id: 'n' + i, lu: false }));
        },
      },
    };
    await notifierPersonnesEnCopie('t1', ['c1', 'c2'], {
      modeles,
      diffuser: (...args) => messages.push(args),
    });
    assert.deepEqual(
      documents.map((d) => d.destinataire),
      ['c1', 'c2'],
    );
    assert.ok(documents.every((d) => d.type === 'TICKET_EN_COPIE'));
    assert.deepEqual(
      messages.map((m) => m[0]),
      ['user:c1', 'user:c2'],
    );
    assert.ok(messages.every((m) => m[1] === 'notification:nouvelle'));
  });
});
