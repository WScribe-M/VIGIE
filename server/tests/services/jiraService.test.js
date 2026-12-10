import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const { composerIssue, creerIssueJira, transmettreAutomatiquement } =
  await import('../../src/services/jiraService.js');

const ID = '64b000000000000000000042';
const GESTIONNAIRE = { id: '64b0000000000000000000a1', role: 'GESTIONNAIRE' };
const JIRA = {
  url: 'https://exemple.atlassian.net',
  email: 'dev@exemple.fr',
  jeton: 'jeton-secret',
  projet: 'VIGIE',
  typeIssue: 'Tâche',
};
const TICKET = {
  _id: ID,
  numero: 42,
  titre: 'Export des factures impossible',
  description: 'Le bouton Exporter renvoie une erreur 500.\nDepuis : ce matin',
  service: { nom: 'ERP' },
  prioriteFinale: 'HAUTE',
  statut: 'EN_COURS',
  jiraIssue: null,
  // Ne doivent jamais partir dans l'issue
  demandeur: { prenom: 'Awa', nom: 'Diallo', email: 'awa.diallo@exemple.fr' },
  commentaires: [{ texte: 'Note interne : certificat expiré', interne: true }],
};

// Faux modèle Ticket : lecture puis écriture conditionnelle, sans base de données
function fauxTicket(lu, { ecrit = true } = {}) {
  const ecritures = [];
  return {
    ecritures,
    Ticket: {
      findById: () => ({ select: () => ({ populate: () => ({ lean: async () => lu }) }) }),
      findOneAndUpdate: (filtre, miseAJour) => {
        ecritures.push({ filtre, miseAJour });
        return {
          select: () => ({ lean: async () => (ecrit ? { _id: ID, statut: lu.statut } : null) }),
        };
      },
    },
  };
}
const clientOk = async () => ({
  cle: 'VIGIE-99',
  url: 'https://exemple.atlassian.net/browse/VIGIE-99',
});

describe('composerIssue : contenu de l’issue Jira (VIGIE-54)', () => {
  const corps = composerIssue(TICKET, { ...JIRA, clientUrl: 'http://localhost:5173' });
  const texte = JSON.stringify(corps);

  it('titre « VIG-0042 · titre », projet et type configurés', () => {
    assert.equal(corps.fields.summary, 'VIG-0042 · Export des factures impossible');
    assert.deepEqual(corps.fields.project, { key: 'VIGIE' });
    assert.deepEqual(corps.fields.issuetype, { name: 'Tâche' });
  });

  it('description, service, priorité en clair et lien vers la fiche', () => {
    assert.ok(texte.includes('Le bouton Exporter renvoie une erreur 500.'));
    assert.ok(texte.includes('ERP'));
    assert.ok(texte.includes('Haute'));
    assert.ok(texte.includes(`http://localhost:5173/tickets/${ID}`));
  });

  it('ni note interne, ni nom ou e-mail du demandeur, ni jeton', () => {
    for (const interdit of ['Awa', 'Diallo', 'awa.diallo', 'certificat expiré', 'jeton-secret']) {
      assert.equal(texte.includes(interdit), false, interdit);
    }
  });
});

describe('creerIssueJira : règles (VIGIE-54)', () => {
  it('crée l’issue, la lie au ticket seulement s’il n’en a pas, et l’ajoute à l’historique', async () => {
    const { ecritures, Ticket } = fauxTicket(TICKET);
    await creerIssueJira(ID, GESTIONNAIRE, {
      jira: JIRA,
      clientJira: clientOk,
      modeles: { Ticket },
    });
    const [{ filtre, miseAJour }] = ecritures;
    assert.deepEqual(filtre, { _id: ID, jiraIssue: null });
    assert.deepEqual(miseAJour.$set.jiraIssue, {
      cle: 'VIGIE-99',
      url: 'https://exemple.atlassian.net/browse/VIGIE-99',
    });
    assert.equal(miseAJour.$push.historique.champ, 'jira');
    assert.equal(miseAJour.$push.historique.nouvelleValeur, 'VIGIE-99');
    assert.equal(miseAJour.$push.historique.auteur, GESTIONNAIRE.id);
  });

  it('409 si le ticket a déjà une issue, sans appeler Jira', async () => {
    const { Ticket } = fauxTicket({ ...TICKET, jiraIssue: { cle: 'VIGIE-12', url: 'x' } });
    await assert.rejects(
      creerIssueJira(ID, GESTIONNAIRE, {
        jira: JIRA,
        clientJira: () => assert.fail('Jira ne doit pas être appelé'),
        modeles: { Ticket },
      }),
      { status: 409 },
    );
  });

  it('409 si une autre création a lié une issue entre-temps', async () => {
    const { Ticket } = fauxTicket(TICKET, { ecrit: false });
    await assert.rejects(
      creerIssueJira(ID, GESTIONNAIRE, { jira: JIRA, clientJira: clientOk, modeles: { Ticket } }),
      { status: 409 },
    );
  });

  it('Jira en panne : erreur et rien n’est écrit sur le ticket', async () => {
    const { ecritures, Ticket } = fauxTicket(TICKET);
    const journal = console.error;
    console.error = () => {};
    try {
      await assert.rejects(
        creerIssueJira(ID, GESTIONNAIRE, {
          jira: JIRA,
          clientJira: async () => {
            throw new Error('Jira a répondu 503');
          },
          modeles: { Ticket },
        }),
        { status: 502 },
      );
    } finally {
      console.error = journal;
    }
    assert.equal(ecritures.length, 0);
  });

  it('sans configuration Jira : 400, sans lire la base', async () => {
    await assert.rejects(creerIssueJira(ID, GESTIONNAIRE, { jira: null, modeles: {} }), {
      status: 400,
    });
  });

  it('ticket clos : 400 ; ticket introuvable ou identifiant invalide : 404', async () => {
    const clos = fauxTicket({ ...TICKET, statut: 'TERMINE' });
    await assert.rejects(
      creerIssueJira(ID, GESTIONNAIRE, { jira: JIRA, clientJira: clientOk, modeles: clos }),
      { status: 400 },
    );
    const absent = fauxTicket(null);
    await assert.rejects(
      creerIssueJira(ID, GESTIONNAIRE, { jira: JIRA, clientJira: clientOk, modeles: absent }),
      { status: 404 },
    );
    await assert.rejects(creerIssueJira('abc', GESTIONNAIRE, { jira: JIRA, modeles: {} }), {
      status: 404,
    });
  });
});

describe('transmettreAutomatiquement : issue à chaque nouveau ticket (décision du 10/12/2026)', () => {
  it('marque l’entrée d’historique AUTOMATIQUE', async () => {
    const { ecritures, Ticket } = fauxTicket(TICKET);
    // signalerModification émet par Socket.io : sans serveur lancé, l'émission est ignorée
    await transmettreAutomatiquement(ID, GESTIONNAIRE, {
      jira: JIRA,
      clientJira: clientOk,
      modeles: { Ticket },
    });
    assert.equal(ecritures[0].miseAJour.$push.historique.ancienneValeur, 'AUTOMATIQUE');
  });

  it('Jira en panne : aucune erreur remontée, rien n’est écrit', async () => {
    const { ecritures, Ticket } = fauxTicket(TICKET);
    const journal = console.error;
    console.error = () => {};
    try {
      await transmettreAutomatiquement(ID, GESTIONNAIRE, {
        jira: JIRA,
        clientJira: async () => {
          throw new Error('Jira a répondu 503');
        },
        modeles: { Ticket },
      });
    } finally {
      console.error = journal;
    }
    assert.equal(ecritures.length, 0);
  });

  it('sans configuration Jira : ne fait rien', async () => {
    await transmettreAutomatiquement(ID, GESTIONNAIRE, { jira: null, modeles: {} });
  });
});
