import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const { verifierAlertesSla } = await import('../../src/services/alerteSlaService.js');

// Mardi 24/11/2026 à 10 h 40 (heure locale) : un Critique d'échéance 11 h est dans ses 25 % restants
const MAINTENANT = new Date(2026, 10, 24, 10, 40);
const ticket = (champs = {}) => ({
  _id: 'ticket-1',
  statut: 'EN_COURS',
  prioriteFinale: 'CRITIQUE',
  echeanceSla: new Date(2026, 10, 24, 11, 0),
  niveauAlerteSla: 'AUCUNE',
  technicien: 'technicien-1',
  ...champs,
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
  const diffuses = [];
  return {
    notifies,
    diffuses,
    notifier: async (...arguments_) => notifies.push(arguments_),
    diffuser: (...arguments_) => diffuses.push(arguments_),
  };
}

describe('verifierAlertesSla : tâche des alertes SLA (VIGIE-20)', () => {
  it('ne lit que les tickets ouverts, hors attente, pas encore rouges et avec une échéance', async () => {
    const modele = fauxModele([]);
    await verifierAlertesSla(MAINTENANT, { modele, ...espions() });
    assert.deepEqual(modele.appels.requete, {
      statut: { $in: ['NOUVEAU', 'EN_COURS'] },
      niveauAlerteSla: { $ne: 'ROUGE' },
      echeanceSla: { $ne: null },
    });
  });

  it('alerte au passage à l’orange : écriture, notification et diffusion', async () => {
    const modele = fauxModele([ticket()]);
    const { notifies, diffuses, notifier, diffuser } = espions();
    const envoyees = await verifierAlertesSla(MAINTENANT, { modele, notifier, diffuser });
    assert.equal(envoyees, 1);
    assert.deepEqual(modele.appels.ecritures[0], { $set: { niveauAlerteSla: 'ORANGE' } });
    assert.deepEqual(notifies, [['ticket-1', 'ORANGE', 'technicien-1']]);
    assert.equal(diffuses.length, 1);
    assert.equal(diffuses[0][1], 'ticket:modifie');
  });

  it('l’écriture est conditionnelle : état, échéance et niveau attendus dans le filtre', async () => {
    const modele = fauxModele([ticket({ niveauAlerteSla: 'ORANGE' })]);
    await verifierAlertesSla(new Date(2026, 10, 24, 11, 5), { modele, ...espions() });
    assert.deepEqual(modele.appels.filtres[0], {
      _id: 'ticket-1',
      statut: 'EN_COURS',
      echeanceSla: new Date(2026, 10, 24, 11, 0),
      niveauAlerteSla: 'ORANGE',
    });
    assert.deepEqual(modele.appels.ecritures[0], { $set: { niveauAlerteSla: 'ROUGE' } });
  });

  it('n’alerte pas si le ticket a changé entre la lecture et l’écriture (rien de modifié)', async () => {
    const modele = fauxModele([ticket()], { modifie: false });
    const { notifies, diffuses, notifier, diffuser } = espions();
    const envoyees = await verifierAlertesSla(MAINTENANT, { modele, notifier, diffuser });
    assert.equal(envoyees, 0);
    assert.deepEqual(notifies, []);
    assert.deepEqual(diffuses, []);
  });

  it('n’écrit rien quand le niveau n’a pas changé (pas de doublon)', async () => {
    const modele = fauxModele([ticket({ niveauAlerteSla: 'ORANGE' })]);
    const { notifies, notifier, diffuser } = espions();
    assert.equal(await verifierAlertesSla(MAINTENANT, { modele, notifier, diffuser }), 0);
    assert.deepEqual(modele.appels.ecritures, []);
    assert.deepEqual(notifies, []);
  });

  it('une notification en échec n’empêche pas d’alerter les autres tickets', async () => {
    const modele = fauxModele([ticket({ _id: 'a' }), ticket({ _id: 'b' })]);
    const diffuses = [];
    const erreurs = console.error;
    console.error = () => {};
    try {
      const envoyees = await verifierAlertesSla(MAINTENANT, {
        modele,
        notifier: async (id) => {
          if (id === 'a') throw new Error('panne');
        },
        diffuser: (...arguments_) => diffuses.push(arguments_),
      });
      assert.equal(envoyees, 1);
      assert.equal(diffuses.length, 1);
    } finally {
      console.error = erreurs;
    }
  });
});
