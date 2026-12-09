import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CANAUX, DOMAINES } from '../../src/models/constantes.js';

// Le service lit la configuration (journée ouvrée) : variables minimales avant l'import
process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const {
  calculerDelaisParDomaine,
  compteursPilotage,
  construireCompteursPilotage,
  mettreEnFormeDelais,
  pipelinePriseEnCharge,
  pipelineResolution,
} = await import('../../src/services/pilotageService.js');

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

  it('prise en charge : moyenne des minutes ouvrées enregistrées, tickets pris en charge seulement', () => {
    const pipeline = pipelinePriseEnCharge();
    // Un ticket encore NOUVEAU (minutesPriseEnCharge null) est ignoré
    assert.deepEqual(etape(pipeline, '$match'), { minutesPriseEnCharge: { $ne: null } });
    assert.deepEqual(etape(pipeline, '$group').moyenneMinutes, { $avg: '$minutesPriseEnCharge' });
    assert.equal(etape(pipeline, '$group')._id, '$domaine');
  });

  it('résolution : moyenne des minutes ouvrées enregistrées, tickets TERMINE seulement', () => {
    const pipeline = pipelineResolution();
    // ABANDONNE exclu par le statut (cadrage 9.10)
    assert.deepEqual(etape(pipeline, '$match'), {
      statut: 'TERMINE',
      minutesResolution: { $ne: null },
    });
    assert.deepEqual(etape(pipeline, '$group').moyenneMinutes, { $avg: '$minutesResolution' });
  });

  it('ajoutent le filtre de visibilité sans perdre leurs propres conditions', () => {
    const visibles = { $or: [{ demandeur: 'x' }] };
    assert.deepEqual(etape(pipelinePriseEnCharge(visibles), '$match'), {
      $or: [{ demandeur: 'x' }],
      minutesPriseEnCharge: { $ne: null },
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

  it('arrondit la moyenne à la minute et garde le nombre de tickets', () => {
    const { domaines } = mettreEnFormeDelais(
      [{ _id: 'RESEAU', moyenneMinutes: 24.4, nbTickets: 16 }],
      [{ _id: 'RESEAU', moyenneMinutes: 400.6, nbTickets: 12 }],
    );
    const reseau = domaines.find((ligne) => ligne.domaine === 'RESEAU');
    assert.deepEqual(reseau.priseEnCharge, { moyenneMinutes: 24, nbTickets: 16 });
    assert.deepEqual(reseau.resolution, { moyenneMinutes: 401, nbTickets: 12 });
  });

  it('un domaine pris en charge mais sans ticket terminé n’a pas de temps de résolution', () => {
    const { domaines } = mettreEnFormeDelais(
      [{ _id: 'APPLICATIF', moyenneMinutes: 60, nbTickets: 2 }],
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
          ? [{ _id: 'RESEAU', moyenneMinutes: 30, nbTickets: 4 }]
          : [{ _id: 'RESEAU', moyenneMinutes: 120, nbTickets: 3 }];
      },
    };

    const { domaines } = await calculerDelaisParDomaine({ id: 'u1', role: 'LECTEUR' }, modele);

    assert.equal(recus.length, 2);
    // Le LECTEUR voit tous les tickets : aucun filtre de visibilité ajouté
    assert.deepEqual(etape(recus[0], '$match'), { minutesPriseEnCharge: { $ne: null } });
    assert.equal(etape(recus[1], '$match').statut, 'TERMINE');
    assert.deepEqual(domaines[0], {
      domaine: 'RESEAU',
      priseEnCharge: { moyenneMinutes: 30, nbTickets: 4 },
      resolution: { moyenneMinutes: 120, nbTickets: 3 },
    });
  });
});

describe('VIGIE-32 : compteurs de pilotage', () => {
  it('initialise les statuts absents à zéro et somme le total', () => {
    assert.deepEqual(construireCompteursPilotage([{ _id: 'NOUVEAU', total: 3 }], 1), {
      total: 3,
      ouverts: 3,
      enRetard: 1,
      parStatut: { NOUVEAU: 3, EN_COURS: 0, EN_ATTENTE_DEMANDEUR: 0, TERMINE: 0, ABANDONNE: 0 },
    });
  });
  it('ne compte ni tickets clos parmi les ouverts, ni statuts inconnus', () => {
    assert.equal(
      construireCompteursPilotage(
        [
          { _id: 'NOUVEAU', total: 2 },
          { _id: 'EN_ATTENTE_DEMANDEUR', total: 1 },
          { _id: 'TERMINE', total: 4 },
          { _id: 'ABANDONNE', total: 1 },
        ],
        0,
      ).ouverts,
      3,
    );
    assert.equal(construireCompteursPilotage([{ _id: '__proto__', total: 99 }], 0).total, 0);
  });
  it('exclut les tickets clos et en attente du retard', async () => {
    const maintenant = new Date('2026-12-08T10:00:00Z');
    let filtre;
    const modele = {
      aggregate: async () => [{ _id: 'EN_COURS', total: 3 }],
      countDocuments: async (recu) => {
        filtre = recu;
        return 2;
      },
    };
    const resultat = await compteursPilotage(maintenant, modele);
    assert.equal(resultat.enRetard, 2);
    assert.deepEqual(filtre.statut.$nin, ['TERMINE', 'ABANDONNE', 'EN_ATTENTE_DEMANDEUR']);
    assert.deepEqual(filtre.echeanceSla, { $lte: maintenant });
  });
});

describe('indicateurs de qualité du pilotage (VIGIE-34)', () => {
  it('pipelineQualite : un seul $group, requalification sur les entrées « priorite »', async () => {
    const { pipelineQualite } = await import('../../src/services/pilotageService.js');
    const pipeline = pipelineQualite();
    assert.deepEqual(etape(pipeline, '$match'), {});
    const groupe = etape(pipeline, '$group');
    assert.equal(groupe._id, null);
    assert.deepEqual(groupe.requalifies.$sum.$cond[0], { $in: ['priorite', '$historique.champ'] });
    assert.deepEqual(groupe.satisfactionMoyenne, { $avg: '$satisfaction' });
    // Seules les entrées « concerne » sont des doublons évités
    assert.equal(groupe.doublonsEvites.$sum.$size.$filter.cond.$eq[1], 'concerne');
  });

  it('pourcentage : arrondi, et null sans dénominateur', async () => {
    const { pourcentage } = await import('../../src/services/pilotageService.js');
    assert.equal(pourcentage(29, 240), 12);
    assert.equal(pourcentage(0, 10), 0);
    assert.equal(pourcentage(3, 0), null);
  });

  it('mise en forme : calcule les taux et garde les 4 canaux dans l’ordre', async () => {
    const { mettreEnFormeQualite } = await import('../../src/services/pilotageService.js');
    const qualite = mettreEnFormeQualite(
      {
        total: 240,
        requalifies: 29,
        termines: 196,
        reouverts: 8,
        doublonsEvites: 17,
        satisfactionMoyenne: 4.5667,
        nbAvis: 52,
      },
      [{ _id: 'EMAIL', nbTickets: 22 }],
      { enRetard: 6, ouverts: 54 },
    );
    assert.deepEqual(qualite.retard, { enRetard: 6, ouverts: 54, taux: 11 });
    assert.equal(qualite.requalification.taux, 12);
    assert.equal(qualite.reouverture.taux, 4);
    assert.deepEqual(
      qualite.canaux.map((c) => c.canal),
      CANAUX,
    );
    assert.equal(qualite.canaux.find((c) => c.canal === 'EMAIL').nbTickets, 22);
    assert.equal(qualite.canaux.find((c) => c.canal === 'DIRECT').nbTickets, 0);
    assert.deepEqual(qualite.satisfaction, { moyenne: 4.6, nbAvis: 52 });
    assert.equal(qualite.doublonsEvites, 17);
  });

  it('sans ticket : taux et satisfaction à null, compteurs à zéro', async () => {
    const { mettreEnFormeQualite } = await import('../../src/services/pilotageService.js');
    const qualite = mettreEnFormeQualite(undefined, [], {});
    assert.equal(qualite.retard.taux, null);
    assert.equal(qualite.requalification.taux, null);
    assert.equal(qualite.reouverture.taux, null);
    assert.deepEqual(qualite.satisfaction, { moyenne: null, nbAvis: 0 });
    assert.equal(qualite.doublonsEvites, 0);
  });

  it('indicateursQualite : assemble les agrégations du modèle injecté', async () => {
    const { indicateursQualite } = await import('../../src/services/pilotageService.js');
    const modele = {
      aggregate: async (pipeline) =>
        pipeline[1].$group._id === null ? [{ total: 10, requalifies: 1 }] : [],
      countDocuments: async () => 2,
    };
    const qualite = await indicateursQualite({ id: 'u', role: 'LECTEUR' }, modele);
    assert.equal(qualite.total, 10);
    assert.equal(qualite.retard.taux, 100);
  });
});
