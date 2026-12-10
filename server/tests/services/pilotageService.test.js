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

describe('volumétrie et charge du pilotage (VIGIE-33)', () => {
  it('semainesRecentes : 8 semaines ISO, de la plus ancienne à la semaine en cours', async () => {
    const { semainesRecentes } = await import('../../src/services/pilotageService.js');
    // Mercredi 9 décembre 2026 : semaine ISO 50, qui commence le lundi 7
    const semaines = semainesRecentes(new Date('2026-12-09T10:00:00Z'));
    assert.equal(semaines.length, 8);
    assert.deepEqual(semaines.at(-1), { cle: '2026-W50', numero: 50, debut: '2026-12-07' });
    assert.deepEqual(semaines[0], { cle: '2026-W43', numero: 43, debut: '2026-10-19' });
  });

  it('semainesRecentes : lundi à 00 h 30 à Paris est déjà dans la nouvelle semaine', async () => {
    const { semainesRecentes } = await import('../../src/services/pilotageService.js');
    // Dimanche 6 décembre 2026, 23 h 30 UTC = lundi 7 décembre, 00 h 30 à Paris
    assert.equal(semainesRecentes(new Date('2026-12-06T23:30:00Z')).at(-1).cle, '2026-W50');
    // Une minute plus tôt, c'est encore dimanche à Paris : semaine 49
    assert.equal(semainesRecentes(new Date('2026-12-06T22:59:00Z')).at(-1).cle, '2026-W49');
  });

  it('semainesRecentes : franchit le changement d’année ISO', async () => {
    const { semainesRecentes } = await import('../../src/services/pilotageService.js');
    // Le 1er janvier 2027 est un vendredi : semaine 53 de 2026
    const semaines = semainesRecentes(new Date('2027-01-01T12:00:00Z'), 3);
    assert.deepEqual(
      semaines.map((s) => s.cle),
      ['2026-W51', '2026-W52', '2026-W53'],
    );
  });

  it('pipelines : visibilité en tête, top des services limité à 5 et trié', async () => {
    const { pipelineServices, pipelineCharge, pipelinePriorites } =
      await import('../../src/services/pilotageService.js');
    const visibles = { $or: [{ demandeur: 'x' }] };
    assert.deepEqual(etape(pipelinePriorites(visibles), '$match'), visibles);
    assert.equal(etape(pipelineServices(), '$limit'), 5);
    assert.deepEqual(etape(pipelineServices(), '$sort'), { nbTickets: -1, _id: 1 });
    assert.deepEqual(etape(pipelineCharge(visibles), '$match'), {
      $or: [{ demandeur: 'x' }],
      statut: { $in: ['EN_COURS', 'EN_ATTENTE_DEMANDEUR'] },
      technicien: { $ne: null },
    });
  });

  it('résolus : tickets TERMINE seulement, par date de clôture', async () => {
    const { pipelineResolus, pipelineCrees, semainesRecentes } =
      await import('../../src/services/pilotageService.js');
    const semaines = semainesRecentes(new Date('2026-12-09T10:00:00Z'));
    const resolus = etape(pipelineResolus(semaines), '$match');
    assert.equal(resolus.statut, 'TERMINE');
    assert.ok(resolus.dateCloture.$gte instanceof Date);
    // Un jour de marge avant le lundi 19 octobre (minuit à Paris est la veille en UTC)
    assert.equal(resolus.dateCloture.$gte.toISOString(), '2026-10-18T00:00:00.000Z');
    assert.ok(etape(pipelineCrees(semaines), '$match').createdAt.$gte instanceof Date);
  });

  it('mise en forme : toutes les priorités et domaines, du plus urgent au moins urgent', async () => {
    const { mettreEnFormeVolumetrie } = await import('../../src/services/pilotageService.js');
    const volumetrie = mettreEnFormeVolumetrie({ priorites: [{ _id: 'HAUTE', nbTickets: 3 }] });
    assert.deepEqual(
      volumetrie.priorites.map((p) => p.priorite),
      ['CRITIQUE', 'HAUTE', 'MOYENNE', 'BASSE'],
    );
    assert.equal(volumetrie.priorites[1].nbTickets, 3);
    assert.equal(volumetrie.total, 3);
    assert.deepEqual(
      volumetrie.domaines.map((d) => d.domaine),
      DOMAINES,
    );
  });

  it('mise en forme : semaines vides à zéro, créés et résolus mis en face', async () => {
    const { mettreEnFormeVolumetrie } = await import('../../src/services/pilotageService.js');
    const volumetrie = mettreEnFormeVolumetrie({
      semaines: [
        { cle: '2026-W49', numero: 49, debut: '2026-11-30' },
        { cle: '2026-W50', numero: 50, debut: '2026-12-07' },
      ],
      crees: [{ _id: '2026-W50', nbTickets: 12 }],
      resolus: [{ _id: '2026-W49', nbTickets: 5 }],
    });
    assert.deepEqual(
      volumetrie.semaines.map(({ cle, crees, resolus }) => [cle, crees, resolus]),
      [
        ['2026-W49', 0, 5],
        ['2026-W50', 12, 0],
      ],
    );
  });

  it('mise en forme : charge triée, gestionnaire sans ticket présent à zéro', async () => {
    const { mettreEnFormeVolumetrie } = await import('../../src/services/pilotageService.js');
    const volumetrie = mettreEnFormeVolumetrie({
      charge: [
        { _id: 'a', nbTickets: 7 },
        { _id: 'b', nbTickets: 2 },
      ],
      personnes: [
        { _id: 'c', prenom: 'Nora', nom: 'Laurent' },
        { _id: 'b', prenom: 'Karim', nom: 'Morel' },
        { _id: 'a', prenom: 'Hugo', nom: 'Bernard' },
      ],
    });
    assert.deepEqual(
      volumetrie.charge.map(({ id, nbTickets }) => [id, nbTickets]),
      [
        ['a', 7],
        ['b', 2],
        ['c', 0],
      ],
    );
  });

  it('mise en forme : nom du service lu à part, repli si inconnu', async () => {
    const { mettreEnFormeVolumetrie } = await import('../../src/services/pilotageService.js');
    const volumetrie = mettreEnFormeVolumetrie({
      services: [
        { _id: 's1', nbTickets: 9 },
        { _id: 's2', nbTickets: 4 },
      ],
      nomsServices: new Map([['s1', 'VPN']]),
    });
    assert.deepEqual(
      volumetrie.services.map(({ nom, nbTickets }) => [nom, nbTickets]),
      [
        ['VPN', 9],
        ['Service inconnu', 4],
      ],
    );
  });

  it('semaines : le $group utilise le format ISO et le fuseau que semainesRecentes suppose', async () => {
    const { pipelineCrees, pipelineResolus, semainesRecentes } =
      await import('../../src/services/pilotageService.js');
    const semaines = semainesRecentes(new Date('2026-12-09T10:00:00Z'));
    // Si le format ou le fuseau change d'un côté seulement, toutes les semaines tombent à zéro
    for (const pipeline of [pipelineCrees(semaines), pipelineResolus(semaines)]) {
      assert.deepEqual(etape(pipeline, '$group')._id.$dateToString.format, '%G-W%V');
      assert.equal(etape(pipeline, '$group')._id.$dateToString.timezone, 'Europe/Paris');
    }
    // La clé produite par semainesRecentes a bien la forme de ce format (« 2026-W50 »)
    assert.match(semaines.at(-1).cle, /^\d{4}-W\d{2}$/);
  });

  it('mise en forme : un technicien introuvable garde sa charge sous « Technicien inconnu »', async () => {
    const { mettreEnFormeVolumetrie } = await import('../../src/services/pilotageService.js');
    const volumetrie = mettreEnFormeVolumetrie({
      charge: [{ _id: 'fantome', nbTickets: 3 }],
      personnes: [{ _id: 'a', prenom: 'Hugo', nom: 'Bernard' }],
    });
    assert.deepEqual(
      volumetrie.charge.map(({ nom, nbTickets }) => [nom, nbTickets]),
      [
        ['Technicien inconnu', 3],
        ['Bernard', 0],
      ],
    );
  });

  it('indicateursVolumetrie : assemble les agrégations et les noms des modèles injectés', async () => {
    const { indicateursVolumetrie } = await import('../../src/services/pilotageService.js');
    const lecture = (resultat) => ({ select: () => ({ lean: async () => resultat }) });
    const modeles = {
      Ticket: { aggregate: async () => [{ _id: 'u1', nbTickets: 2 }] },
      Service: { find: () => lecture([{ _id: 'u1', nom: 'VPN' }]) },
      User: { find: () => lecture([{ _id: 'u1', prenom: 'Hugo', nom: 'Bernard' }]) },
    };
    const volumetrie = await indicateursVolumetrie(
      { id: 'x', role: 'LECTEUR' },
      new Date('2026-12-09T10:00:00Z'),
      modeles,
    );
    assert.equal(volumetrie.semaines.length, 8);
    assert.deepEqual(volumetrie.services, [{ id: 'u1', nom: 'VPN', nbTickets: 2 }]);
    assert.deepEqual(volumetrie.charge, [
      { id: 'u1', prenom: 'Hugo', nom: 'Bernard', nbTickets: 2 },
    ]);
  });
});

describe('requalifications par demandeur (VIGIE-26)', () => {
  it('pipeline : exclut les tickets créés pour un tiers et garde la visibilité', async () => {
    const { pipelineRequalificationsDemandeurs } =
      await import('../../src/services/pilotageService.js');
    const [{ $match }] = pipelineRequalificationsDemandeurs({ demandeur: 'x' });
    assert.equal($match.demandeur, 'x');
    assert.deepEqual($match.$expr, { $eq: ['$createur', '$demandeur'] });
  });

  it('pipeline : un ticket compte une fois, seulement s’il a une requalification à la baisse', async () => {
    const { NB_DEMANDEURS, pipelineRequalificationsDemandeurs } =
      await import('../../src/services/pilotageService.js');
    const pipeline = pipelineRequalificationsDemandeurs();
    const groupe = pipeline[1].$group;
    assert.equal(groupe._id, '$demandeur');
    // $cond [ au moins une entrée retenue, 1, 0 ] : jamais la taille de la liste
    const [condition, un, zero] = groupe.nbRequalifies.$sum.$cond;
    assert.deepEqual([un, zero], [1, 0]);
    assert.equal(condition.$gt[1], 0);
    const { input, cond } = condition.$gt[0].$size.$filter;
    assert.equal(input, '$historique');
    assert.deepEqual(cond.$and[0], { $eq: ['$$this.champ', 'priorite'] });
    // À la baisse : le rang de la nouvelle valeur est plus petit que celui de l'ancienne
    const ordre = ['BASSE', 'MOYENNE', 'HAUTE', 'CRITIQUE'];
    assert.deepEqual(cond.$and[1], {
      $lt: [
        { $indexOfArray: [ordre, '$$this.nouvelleValeur'] },
        { $indexOfArray: [ordre, '$$this.ancienneValeur'] },
      ],
    });
    assert.deepEqual(pipeline[2], { $match: { nbRequalifies: { $gt: 0 } } });
    assert.deepEqual(pipeline[3], { $sort: { nbRequalifies: -1, nbTickets: 1, _id: 1 } });
    assert.deepEqual(pipeline[4], { $limit: NB_DEMANDEURS });
  });

  it('mise en forme : taux ≤ 100 %, ordre conservé, demandeur introuvable gardé', async () => {
    const { mettreEnFormeRequalifications } = await import('../../src/services/pilotageService.js');
    const resultat = mettreEnFormeRequalifications(
      [
        { _id: 'u1', nbTickets: 6, nbRequalifies: 4 },
        { _id: 'u2', nbTickets: 2, nbRequalifies: 2 },
        { _id: 'u3', nbTickets: 201, nbRequalifies: 1 },
      ],
      [{ _id: 'u1', prenom: 'Awa', nom: 'Diallo' }],
    );
    assert.deepEqual(resultat, [
      { id: 'u1', prenom: 'Awa', nom: 'Diallo', nbTickets: 6, nbRequalifies: 4, taux: 67 },
      { id: 'u2', prenom: '', nom: '', nbTickets: 2, nbRequalifies: 2, taux: 100 },
      { id: 'u3', prenom: '', nom: '', nbTickets: 201, nbRequalifies: 1, taux: 0 },
    ]);
  });

  it('mise en forme : aucun demandeur concerné → liste vide', async () => {
    const { mettreEnFormeRequalifications } = await import('../../src/services/pilotageService.js');
    assert.deepEqual(mettreEnFormeRequalifications(), []);
  });

  it('indicateursRequalifications : assemble l’agrégation et les noms des modèles injectés', async () => {
    const { indicateursRequalifications } = await import('../../src/services/pilotageService.js');
    const modeles = {
      Ticket: { aggregate: async () => [{ _id: 'u1', nbTickets: 4, nbRequalifies: 1 }] },
      User: {
        find: () => ({
          select: () => ({ lean: async () => [{ _id: 'u1', prenom: 'Léa', nom: 'Martin' }] }),
        }),
      },
    };
    const resultat = await indicateursRequalifications({ id: 'x', role: 'LECTEUR' }, modeles);
    assert.deepEqual(resultat.demandeurs, [
      { id: 'u1', prenom: 'Léa', nom: 'Martin', nbTickets: 4, nbRequalifies: 1, taux: 25 },
    ]);
  });
});
