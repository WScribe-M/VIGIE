import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';
const { notifierPersonnesEnCopie } = await import('../../src/services/notificationService.js');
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
