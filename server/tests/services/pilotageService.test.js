import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { construireCompteursPilotage } from '../../src/services/pilotageService.js';

describe('VIGIE-32 : compteurs Pilotage', () => {
  it('initialise les statuts absents à zéro et somme le total', () => {
    assert.deepEqual(construireCompteursPilotage([{ _id: 'NOUVEAU', total: 3 }], 1), {
      total: 3,
      ouverts: 3,
      enRetard: 1,
      parStatut: {
        NOUVEAU: 3,
        EN_COURS: 0,
        EN_ATTENTE_DEMANDEUR: 0,
        TERMINE: 0,
        ABANDONNE: 0,
      },
    });
  });

  it('exclut les tickets clos du nombre de tickets ouverts', () => {
    const resultat = construireCompteursPilotage(
      [
        { _id: 'NOUVEAU', total: 2 },
        { _id: 'EN_ATTENTE_DEMANDEUR', total: 1 },
        { _id: 'TERMINE', total: 4 },
        { _id: 'ABANDONNE', total: 1 },
      ],
      0,
    );
    assert.equal(resultat.total, 8);
    assert.equal(resultat.ouverts, 3);
  });

  it('ne compte pas un statut inconnu', () => {
    assert.equal(construireCompteursPilotage([{ _id: '__proto__', total: 99 }], 0).total, 0);
  });
});
