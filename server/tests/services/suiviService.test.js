import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import mongoose from 'mongoose';

// Le service lit la configuration (journée ouvrée) : variables minimales avant l'import
process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const {
  FENETRE_ESTIMATION_JOURS,
  TICKETS_MIN_ESTIMATION,
  TRI_FILE,
  calculerPositionFile,
  filtreTicketsDevant,
  mettreEnFormeEstimation,
  pipelineEstimation,
  signalerFileModifiee,
  suiviTicket,
} = await import('../../src/services/suiviService.js');

// Suivi de la prise en charge (VIGIE-41), sans base de données : le modèle est simulé

const TICKET_ID = '665a1f0c2b7e4a00000000a1';
const DEMANDEUR = { id: '665a1f0c2b7e4a0000000001', role: 'CLIENT' };
const SUIVEUR = { id: '665a1f0c2b7e4a0000000002', role: 'CLIENT' };
const AUTRE_CLIENT = { id: '665a1f0c2b7e4a0000000003', role: 'CLIENT' };
const MAINTENANT = new Date('2026-11-20T10:00:00Z');

// Requête Mongoose chaînable (select, lean) qui renvoie `resultat`
function requete(resultat) {
  const chaine = { select: () => chaine, lean: async () => resultat };
  return chaine;
}

function ticketNouveau(champs = {}) {
  return {
    _id: TICKET_ID,
    statut: 'NOUVEAU',
    prioriteFinale: 'HAUTE',
    rangPriorite: 3,
    echeanceSla: new Date('2026-11-20T18:00:00Z'),
    demandeur: DEMANDEUR.id,
    suiveurs: [SUIVEUR.id],
    enCopie: [],
    ...champs,
  };
}

// Modèle simulé : chaque méthode appelée est enregistrée
function modeleSimule({ ticket = ticketNouveau(), devant = 3, groupes = [], tickets = [] } = {}) {
  return {
    findById: mock.fn(() => requete(ticket)),
    countDocuments: mock.fn(async () => devant),
    aggregate: mock.fn(async () => groupes),
    find: mock.fn(() => requete(tickets)),
  };
}

// Applique un filtre de filtreTicketsDevant à un ticket en mémoire : égalité, $gt, $lt et $or
// suffisent. Sert à vérifier que la position comptée suit exactement l'ordre de TRI_FILE.
function correspond(ticket, filtre) {
  return Object.entries(filtre).every(([champ, condition]) => {
    if (champ === '$or') return condition.some((branche) => correspond(ticket, branche));
    const valeur = ticket[champ];
    if (condition && typeof condition === 'object' && '$gt' in condition) {
      return valeur > condition.$gt;
    }
    if (condition && typeof condition === 'object' && '$lt' in condition) {
      return valeur < condition.$lt;
    }
    return String(valeur) === String(condition);
  });
}

// Trie comme MongoDB avec TRI_FILE (1 croissant, -1 décroissant, champ après champ)
function trierCommeLaFile(tickets) {
  return [...tickets].sort((a, b) => {
    for (const [champ, sens] of Object.entries(TRI_FILE)) {
      const [x, y] = [a[champ], b[champ]].map((v) => (v instanceof Date ? v.getTime() : String(v)));
      if (x < y) return -sens;
      if (x > y) return sens;
    }
    return 0;
  });
}

describe('position dans la file (VIGIE-41)', () => {
  it('même ordre que « À traiter » : priorité décroissante, échéance croissante, puis ancienneté', () => {
    assert.deepEqual(TRI_FILE, { rangPriorite: -1, echeanceSla: 1, _id: 1 });
  });

  it('chaque ticket a pour position son rang dans la file triée', () => {
    const date = (heure) => new Date(`2026-11-20T${heure}:00Z`);
    const id = (n) => `665a1f0c2b7e4a00000000${String(n).padStart(2, '0')}`;
    const file = [
      { _id: id(1), statut: 'NOUVEAU', rangPriorite: 2, echeanceSla: date('09') },
      { _id: id(2), statut: 'NOUVEAU', rangPriorite: 4, echeanceSla: date('14') },
      { _id: id(3), statut: 'NOUVEAU', rangPriorite: 3, echeanceSla: date('11') },
      // Même échéance que le suivant (créés la nuit) : le plus ancien passe devant
      { _id: id(4), statut: 'NOUVEAU', rangPriorite: 3, echeanceSla: date('10') },
      { _id: id(5), statut: 'NOUVEAU', rangPriorite: 3, echeanceSla: date('10') },
      { _id: id(6), statut: 'NOUVEAU', rangPriorite: 4, echeanceSla: date('12') },
    ];
    // Un ticket pris en charge ne compte plus, même très prioritaire
    const enCours = { _id: id(7), statut: 'EN_COURS', rangPriorite: 4, echeanceSla: date('08') };
    const triee = trierCommeLaFile(file);
    assert.deepEqual(
      triee.map((ticket) => ticket._id),
      [id(6), id(2), id(4), id(5), id(3), id(1)],
    );
    for (const [index, ticket] of triee.entries()) {
      const filtre = filtreTicketsDevant(ticket);
      const devant = [...file, enCours].filter((autre) => correspond(autre, filtre));
      assert.equal(devant.length + 1, index + 1, `position de ${ticket._id}`);
    }
  });

  it('compte les tickets devant sans jamais les lire : un simple nombre', async () => {
    const modele = modeleSimule({ devant: 3 });
    assert.equal(await calculerPositionFile(ticketNouveau(), modele), 4);
    assert.equal(modele.find.mock.callCount(), 0);
    assert.equal(modele.countDocuments.mock.calls[0].arguments[0].statut, 'NOUVEAU');
  });

  it('premier de la file : position 1', async () => {
    assert.equal(await calculerPositionFile(ticketNouveau(), modeleSimule({ devant: 0 })), 1);
  });
});

describe('estimation de prise en charge (VIGIE-41)', () => {
  it('seuils confirmés : 90 jours, 10 tickets minimum (cadrage 9.10)', () => {
    assert.equal(FENETRE_ESTIMATION_JOURS, 90);
    assert.equal(TICKETS_MIN_ESTIMATION, 10);
  });

  it('pipeline : même priorité, pris en charge ces 90 derniers jours, 25e et 75e percentiles', () => {
    const [{ $match }, { $group }] = pipelineEstimation('HAUTE', MAINTENANT);
    assert.equal($match.prioriteFinale, 'HAUTE');
    assert.deepEqual($match.minutesPriseEnCharge, { $ne: null });
    assert.deepEqual($match.datePriseEnCharge, { $gte: new Date('2026-08-22T10:00:00Z') });
    assert.deepEqual($group.quartiles.$percentile, {
      input: '$minutesPriseEnCharge',
      p: [0.25, 0.75],
      method: 'approximate',
    });
  });

  it('sous 10 tickets comparables : aucune estimation', () => {
    assert.equal(mettreEnFormeEstimation([]), null);
    assert.equal(mettreEnFormeEstimation([{ nbTickets: 9, quartiles: [60, 150] }]), null);
  });

  it('à partir de 10 tickets : fourchette en minutes ouvrées arrondies', () => {
    assert.deepEqual(mettreEnFormeEstimation([{ nbTickets: 10, quartiles: [59.6, 150.2] }]), {
      minMinutes: 60,
      maxMinutes: 150,
    });
  });
});

describe('GET /api/tickets/:id/suivi (VIGIE-41)', () => {
  it('ticket inexistant ou identifiant invalide : 404', async () => {
    await assert.rejects(suiviTicket('abc', DEMANDEUR, MAINTENANT, modeleSimule()), {
      status: 404,
    });
    await assert.rejects(
      suiviTicket(TICKET_ID, DEMANDEUR, MAINTENANT, modeleSimule({ ticket: null })),
      { status: 404 },
    );
  });

  it('ticket que l’utilisateur ne peut pas voir : 404 comme un ticket inexistant, sans rien calculer', async () => {
    const modele = modeleSimule();
    await assert.rejects(suiviTicket(TICKET_ID, AUTRE_CLIENT, MAINTENANT, modele), {
      status: 404,
      message: 'Ticket introuvable',
    });
    assert.equal(modele.countDocuments.mock.callCount(), 0);
    assert.equal(modele.aggregate.mock.callCount(), 0);
  });

  it('demandeur et suiveur d’un ticket NOUVEAU : position et estimation', async () => {
    for (const utilisateur of [DEMANDEUR, SUIVEUR]) {
      const modele = modeleSimule({
        devant: 3,
        groupes: [{ nbTickets: 12, quartiles: [60, 150] }],
      });
      const suivi = await suiviTicket(TICKET_ID, utilisateur, MAINTENANT, modele);
      assert.equal(suivi.position, 4);
      assert.deepEqual(suivi.estimation, { minMinutes: 60, maxMinutes: 150 });
      assert.equal(typeof suivi.minutesParJour, 'number');
      // Estimation sur la priorité du ticket
      assert.equal(modele.aggregate.mock.calls[0].arguments[0][0].$match.prioriteFinale, 'HAUTE');
    }
  });

  it('le support voit aussi le suivi (peutVoirTicket)', async () => {
    const suivi = await suiviTicket(
      TICKET_ID,
      { id: 'x', role: 'LECTEUR' },
      MAINTENANT,
      modeleSimule({ devant: 0 }),
    );
    assert.equal(suivi.position, 1);
    assert.equal(suivi.estimation, null);
  });

  it('après la prise en charge : plus de position ni d’estimation', async () => {
    const modele = modeleSimule({ ticket: ticketNouveau({ statut: 'EN_COURS' }) });
    const suivi = await suiviTicket(TICKET_ID, DEMANDEUR, MAINTENANT, modele);
    assert.equal(suivi.position, null);
    assert.equal(suivi.estimation, null);
    assert.equal(modele.countDocuments.mock.callCount(), 0);
  });
});

describe('file:modifiee (VIGIE-41)', () => {
  it('émis sans données vers les personnes des tickets NOUVEAU, chacune une fois', async () => {
    const commun = new mongoose.Types.ObjectId();
    const modele = modeleSimule({
      tickets: [
        { demandeur: DEMANDEUR.id, suiveurs: [commun], enCopie: [] },
        { demandeur: commun, suiveurs: [SUIVEUR.id] },
      ],
    });
    const envoyer = mock.fn();
    await signalerFileModifiee(modele, envoyer);
    assert.deepEqual(modele.find.mock.calls[0].arguments[0], { statut: 'NOUVEAU' });
    assert.equal(envoyer.mock.callCount(), 1);
    const [rooms, evenement, ...donnees] = envoyer.mock.calls[0].arguments;
    assert.equal(evenement, 'file:modifiee');
    assert.deepEqual(donnees, []);
    assert.deepEqual(rooms.sort(), [
      `user:${DEMANDEUR.id}`,
      `user:${SUIVEUR.id}`,
      `user:${commun}`,
    ]);
  });

  it('file vide : rien n’est émis', async () => {
    const envoyer = mock.fn();
    await signalerFileModifiee(modeleSimule({ tickets: [] }), envoyer);
    assert.equal(envoyer.mock.callCount(), 0);
  });

  it('une panne ne fait pas échouer la modification déjà enregistrée', async () => {
    const modele = {
      find: () => ({
        select: () => ({
          lean: async () => {
            throw new Error('base indisponible');
          },
        }),
      }),
    };
    const erreur = mock.method(console, 'error', () => {});
    await signalerFileModifiee(modele, mock.fn());
    assert.equal(erreur.mock.callCount(), 1);
    erreur.mock.restore();
  });
});
