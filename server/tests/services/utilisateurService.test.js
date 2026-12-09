import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const { filtreRecherche } = await import('../../src/services/utilisateurService.js');

describe('filtreRecherche : annuaire des demandeurs (VIGIE-10)', () => {
  it('ne cherche que les comptes CLIENT actifs', () => {
    const filtre = filtreRecherche('léa');
    assert.equal(filtre.role, 'CLIENT');
    assert.equal(filtre.actif, true);
  });

  it('chaque mot doit se trouver dans le nom ou le prénom (« léa mar » trouve Léa Martin)', () => {
    const { $and } = filtreRecherche('léa mar');
    assert.equal($and.length, 2);
    const trouve = (condition, nom, prenom) =>
      condition.$or.some((critere) => critere.nom?.test(nom) || critere.prenom?.test(prenom));
    assert.ok($and.every((condition) => trouve(condition, 'Martin', 'Léa')));
    assert.ok(!$and.every((condition) => trouve(condition, 'Diallo', 'Awa')));
  });

  it('lit le texte tel quel : une expression régulière ne passe pas', () => {
    const { $and } = filtreRecherche('.*');
    assert.equal($and[0].$or[0].nom.test('Martin'), false);
  });

  it('refuse une recherche absente, trop courte, trop longue ou qui n’est pas un texte', () => {
    for (const q of ['', ' ', 'a', ' a ', 'x'.repeat(101), { $ne: '' }, undefined]) {
      assert.throws(() => filtreRecherche(q), { status: 400 }, String(q));
    }
  });
});
