import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';
const { chercherCollegues } = await import('../../src/services/utilisateurService.js');

describe('VIGIE-28 : annuaire minimal des collegues', () => {
  it('cherche seulement les clients actifs hors compte courant, et ne lit que les noms', async () => {
    let filtre, projection;
    const donnees = [{ _id: 'c2', prenom: 'Lea', nom: 'Martin' }];
    const resultat = await chercherCollegues('lea', 'c1', {
      chercher: (f) => {
        filtre = f;
        return {
          select: (p) => {
            projection = p;
            return { sort: () => ({ limit: () => ({ lean: async () => donnees }) }) };
          },
        };
      },
    });
    assert.equal(filtre.role, 'CLIENT');
    assert.equal(filtre.actif, true);
    assert.deepEqual(filtre._id, { $ne: 'c1' });
    assert.equal(projection, '_id prenom nom');
    assert.deepEqual(resultat, donnees);
  });
  it('refuse une recherche trop courte', async () => {
    await assert.rejects(chercherCollegues('a', 'c1'), { status: 400 });
  });
});
