import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const { preparerDonneesCreation } = await import('../../src/controllers/ticketController.js');

describe('VIGIE-28 : decodage enCopie', () => {
  it('accepte les identifiants en JSON multipart et JSON natif', () => {
    const ids = ['665a1f0c2b7e4a0000000099'];
    assert.deepEqual(
      preparerDonneesCreation({ body: { enCopie: JSON.stringify(ids) } }).enCopie,
      ids,
    );
    assert.deepEqual(preparerDonneesCreation({ body: { enCopie: ids } }).enCopie, ids);
  });
  it('refuse une chaine JSON invalide', () => {
    assert.throws(() => preparerDonneesCreation({ body: { enCopie: '[oups' } }), { status: 400 });
  });
});

describe('VIGIE-35 : création JSON et multipart', () => {
  it('préserve la description objet envoyée en JSON', () => {
    const description = { probleme: 'VPN coupé', depuis: 'Ce matin' };
    assert.deepEqual(preparerDonneesCreation({ body: { description } }).description, description);
  });

  it('décode la description JSON en multipart', () => {
    const description = { probleme: 'VPN coupé', depuis: 'Ce matin' };
    assert.deepEqual(
      preparerDonneesCreation({ body: { description: JSON.stringify(description) } }).description,
      description,
    );
  });

  it('refuse une description JSON mal formée avec 400', () => {
    assert.throws(() => preparerDonneesCreation({ body: { description: '{oups' } }), {
      status: 400,
    });
  });

  it('tolère un corps vide pour laisser la validation métier répondre 400', () => {
    assert.deepEqual(preparerDonneesCreation({ body: {} }), {});
  });
});
