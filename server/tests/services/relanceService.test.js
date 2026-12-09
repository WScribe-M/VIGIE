import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const { dateRelance, relanceDue, verifierRelances } =
  await import('../../src/services/relanceService.js');

// Les relances comptent des jours calendaires : dates en heure locale, sans heures ouvrées
const jour = (j, h = 10) => new Date(2026, 10, j, h, 0);
const MAINTENANT = jour(24);
const DELAI = 3;
const ticket = (champs = {}) => ({
  _id: 'ticket-1',
  statut: 'EN_ATTENTE_DEMANDEUR',
  dateStatut: jour(20),
  dateCloture: null,
  derniereRelance: null,
  demandeur: 'demandeur-1',
  ...champs,
});

describe('dateRelance', () => {
  it('annonce la relance 3 jours après l’entrée dans le statut', () => {
    assert.deepEqual(dateRelance(ticket(), DELAI), jour(23));
  });

  it('ne relance qu’une fois par entrée dans le statut', () => {
    assert.equal(dateRelance(ticket({ derniereRelance: jour(23) }), DELAI), null);
  });

  it('relance de nouveau après une nouvelle entrée dans le statut', () => {
    // Relancé le 23, le demandeur répond, le ticket repasse en attente le 24
    const attente = ticket({ dateStatut: jour(24), derniereRelance: jour(23) });
    assert.deepEqual(dateRelance(attente, DELAI), jour(27));
  });

  it('ne relance que les tickets en attente du demandeur ou terminés', () => {
    for (const statut of ['NOUVEAU', 'EN_COURS', 'ABANDONNE']) {
      assert.equal(dateRelance(ticket({ statut }), DELAI), null, statut);
    }
  });

  it('ne relance pas un ticket terminé dont la contestation sera close', () => {
    // Délai de relance (16 jours) plus long que le délai de contestation (15 jours)
    const termine = ticket({ statut: 'TERMINE', dateCloture: jour(1) });
    assert.equal(dateRelance({ ...termine, dateStatut: jour(1) }, 16), null);
    assert.deepEqual(dateRelance({ ...termine, dateStatut: jour(1) }, DELAI), jour(4));
  });
});

describe('relanceDue', () => {
  it('est due une fois le délai écoulé, pas avant', () => {
    assert.equal(relanceDue(ticket(), MAINTENANT, DELAI), true);
    assert.equal(relanceDue(ticket({ dateStatut: jour(22) }), MAINTENANT, DELAI), false);
  });

  it('n’invite plus à contester un ticket terminé depuis plus de 15 jours', () => {
    // Serveur arrêté : la passe tourne bien après la date de relance prévue
    const termine = ticket({ statut: 'TERMINE', dateStatut: jour(1), dateCloture: jour(1) });
    assert.equal(relanceDue(termine, jour(10), DELAI), true);
    assert.equal(relanceDue(termine, jour(17), DELAI), false);
  });
});

// Faux modèle : find() renvoie les tickets donnés, updateOne() note ses appels et répond
// « modifié » ou non, comme le fait MongoDB quand l'état attendu du filtre est (ou n'est plus) vrai
function fauxModele(tickets, { modifie = true } = {}) {
  const appels = { filtres: [], ecritures: [], requete: null };
  return {
    appels,
    find(requete) {
      appels.requete = requete;
      return { select: () => ({ lean: async () => tickets }) };
    },
    async updateOne(filtre, ecriture) {
      appels.filtres.push(filtre);
      appels.ecritures.push(ecriture);
      return { modifiedCount: modifie ? 1 : 0 };
    },
  };
}

function espions() {
  const notifies = [];
  const diffusions = [];
  return {
    notifies,
    diffusions,
    notifier: async (...args) => notifies.push(args),
    diffuser: (...args) => diffusions.push(args),
  };
}

describe('verifierRelances', () => {
  it('relance le demandeur et note la relance sans toucher au statut', async () => {
    const modele = fauxModele([ticket()]);
    const { notifies, diffusions, notifier, diffuser } = espions();
    const envoyees = await verifierRelances(MAINTENANT, {
      modele,
      notifier,
      diffuser,
      delaiJours: DELAI,
    });

    assert.equal(envoyees, 1);
    assert.deepEqual(notifies, [['ticket-1', 'demandeur-1']]);
    // Seule derniereRelance est écrite : jamais de clôture ni d'abandon automatique
    assert.deepEqual(modele.appels.ecritures, [{ $set: { derniereRelance: MAINTENANT } }]);
    assert.equal(diffusions[0][1], 'ticket:modifie');
  });

  it('pose l’état attendu dans le filtre de mise à jour', async () => {
    const modele = fauxModele([ticket()]);
    await verifierRelances(MAINTENANT, { modele, ...espions(), delaiJours: DELAI });
    assert.deepEqual(modele.appels.filtres[0], {
      _id: 'ticket-1',
      statut: 'EN_ATTENTE_DEMANDEUR',
      dateStatut: jour(20),
      derniereRelance: null,
    });
  });

  it('ne relance pas si le ticket a changé entre la lecture et l’écriture', async () => {
    const modele = fauxModele([ticket()], { modifie: false });
    const { notifies, notifier, diffuser } = espions();
    const envoyees = await verifierRelances(MAINTENANT, {
      modele,
      notifier,
      diffuser,
      delaiJours: DELAI,
    });
    assert.equal(envoyees, 0);
    assert.equal(notifies.length, 0);
  });

  it('ignore un ticket déjà relancé dans ce statut', async () => {
    const modele = fauxModele([ticket({ derniereRelance: jour(23) })]);
    const { notifies, notifier, diffuser } = espions();
    await verifierRelances(MAINTENANT, { modele, notifier, diffuser, delaiJours: DELAI });
    assert.equal(modele.appels.filtres.length, 0);
    assert.equal(notifies.length, 0);
  });

  it('continue avec les autres tickets si une relance échoue', async () => {
    const modele = fauxModele([ticket({ _id: 'a' }), ticket({ _id: 'b' })]);
    const notifies = [];
    const erreurConsole = console.error;
    console.error = () => {};
    try {
      const envoyees = await verifierRelances(MAINTENANT, {
        modele,
        delaiJours: DELAI,
        diffuser: () => {},
        notifier: async (id) => {
          if (id === 'a') throw new Error('panne');
          notifies.push(id);
        },
      });
      assert.equal(envoyees, 1);
      assert.deepEqual(notifies, ['b']);
    } finally {
      console.error = erreurConsole;
    }
  });
});
