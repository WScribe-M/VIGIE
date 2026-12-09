import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const { notifierAlerteSla, notifierCreationPourTiers } =
  await import('../../src/services/notificationService.js');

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

describe('notifierCreationPourTiers : le tiers est prévenu (VIGIE-10)', () => {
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
