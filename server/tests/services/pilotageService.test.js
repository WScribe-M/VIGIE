import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DOMAINES } from '../../src/models/constantes.js';
import {
  calculerDelaisParDomaine,
  mettreEnFormeDelais,
  pipelinePriseEnCharge,
  pipelineResolution,
} from '../../src/services/pilotageService.js';

const HEURE = 60 * 60 * 1000;

// Étapes d'un pipeline, par nom d'opérateur ($match, $group, $sort)
const etape = (pipeline, nom) => pipeline.find((element) => nom in element)?.[nom];

describe('délais du pilotage : pipelines d’agrégation (VIGIE-24)', () => {
  it('suivent l’ordre $match, $group, $sort', () => {
    for (const pipeline of [pipelinePriseEnCharge(), pipelineResolution()]) {
      assert.deepEqual(
        pipeline.map((element) => Object.keys(element)[0]),
        ['$match', '$group', '$sort'],
      );
    }
  });

  it('prise en charge : datePriseEnCharge − createdAt, tickets pris en charge seulement', () => {
    const pipeline = pipelinePriseEnCharge();
    // Un ticket encore NOUVEAU (datePriseEnCharge null) est ignoré
    assert.deepEqual(etape(pipeline, '$match'), { datePriseEnCharge: { $ne: null } });
    assert.deepEqual(etape(pipeline, '$group').moyenneMs, {
      $avg: { $subtract: ['$datePriseEnCharge', '$createdAt'] },
    });
    assert.equal(etape(pipeline, '$group')._id, '$domaine');
  });

  it('résolution : dateCloture − createdAt, tickets TERMINE seulement (ABANDONNE exclus)', () => {
    const pipeline = pipelineResolution();
    // dateCloture est aussi remplie pour ABANDONNE : le statut doit filtrer (cadrage 9.10)
    assert.deepEqual(etape(pipeline, '$match'), {
      statut: 'TERMINE',
      dateCloture: { $ne: null },
    });
    assert.deepEqual(etape(pipeline, '$group').moyenneMs, {
      $avg: { $subtract: ['$dateCloture', '$createdAt'] },
    });
  });

  it('ajoutent le filtre de visibilité sans perdre leurs propres conditions', () => {
    const visibles = { $or: [{ demandeur: 'x' }] };
    assert.deepEqual(etape(pipelinePriseEnCharge(visibles), '$match'), {
      $or: [{ demandeur: 'x' }],
      datePriseEnCharge: { $ne: null },
    });
    assert.equal(etape(pipelineResolution(visibles), '$match').statut, 'TERMINE');
  });
});

describe('délais du pilotage : mise en forme', () => {
  it('donne un élément par domaine, dans l’ordre de constantes.js, même sans ticket', () => {
    const { domaines } = mettreEnFormeDelais([], []);
    assert.deepEqual(
      domaines.map((ligne) => ligne.domaine),
      DOMAINES,
    );
    for (const ligne of domaines) {
      assert.deepEqual(ligne.priseEnCharge, { moyenneMinutes: null, nbTickets: 0 });
      assert.deepEqual(ligne.resolution, { moyenneMinutes: null, nbTickets: 0 });
    }
  });

  it('convertit la moyenne en minutes arrondies et garde le nombre de tickets', () => {
    const { domaines } = mettreEnFormeDelais(
      [{ _id: 'RESEAU', moyenneMs: 24.4 * 60 * 1000, nbTickets: 16 }],
      [{ _id: 'RESEAU', moyenneMs: 6 * HEURE + 40 * 60 * 1000 + 31 * 1000, nbTickets: 12 }],
    );
    const reseau = domaines.find((ligne) => ligne.domaine === 'RESEAU');
    assert.deepEqual(reseau.priseEnCharge, { moyenneMinutes: 24, nbTickets: 16 });
    assert.deepEqual(reseau.resolution, { moyenneMinutes: 401, nbTickets: 12 });
  });

  it('un domaine pris en charge mais sans ticket terminé n’a pas de temps de résolution', () => {
    const { domaines } = mettreEnFormeDelais(
      [{ _id: 'APPLICATIF', moyenneMs: HEURE, nbTickets: 2 }],
      [],
    );
    const applicatif = domaines.find((ligne) => ligne.domaine === 'APPLICATIF');
    assert.deepEqual(applicatif.priseEnCharge, { moyenneMinutes: 60, nbTickets: 2 });
    assert.deepEqual(applicatif.resolution, { moyenneMinutes: null, nbTickets: 0 });
  });
});

describe('délais du pilotage : calcul', () => {
  it('lance les deux agrégations et met le résultat en forme', async () => {
    const recus = [];
    const modele = {
      async aggregate(pipeline) {
        recus.push(pipeline);
        // Première agrégation : prise en charge ; seconde : résolution
        return recus.length === 1
          ? [{ _id: 'RESEAU', moyenneMs: 30 * 60 * 1000, nbTickets: 4 }]
          : [{ _id: 'RESEAU', moyenneMs: 2 * HEURE, nbTickets: 3 }];
      },
    };

    const { domaines } = await calculerDelaisParDomaine({ id: 'u1', role: 'LECTEUR' }, modele);

    assert.equal(recus.length, 2);
    // Le LECTEUR voit tous les tickets : aucun filtre de visibilité ajouté
    assert.deepEqual(etape(recus[0], '$match'), { datePriseEnCharge: { $ne: null } });
    assert.equal(etape(recus[1], '$match').statut, 'TERMINE');
    assert.deepEqual(domaines[0], {
      domaine: 'RESEAU',
      priseEnCharge: { moyenneMinutes: 30, nbTickets: 4 },
      resolution: { moyenneMinutes: 120, nbTickets: 3 },
    });
  });
});
