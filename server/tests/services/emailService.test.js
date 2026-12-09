import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const {
  LIBELLES_STATUT,
  adresseValide,
  comptesJoignables,
  composerEmailRelance,
  composerEmailStatut,
  destinatairesStatut,
  envoyerEmailRelance,
  envoyerEmailsStatut,
  lienTicket,
} = await import('../../src/services/emailService.js');
const libellesClient = await import('../../../client/src/styles/libelles.js');

const TICKET = {
  _id: 't1',
  numero: 42,
  titre: 'VPN coupé',
  statut: 'EN_ATTENTE_DEMANDEUR',
  demandeur: 'awa',
  suiveurs: ['lea', 'awa'],
  enCopie: ['marc'],
  doublonDe: null,
};

// Comptes de démonstration : un désactivé, un sans adresse valide
const COMPTES = [
  { _id: 'awa', prenom: 'Awa', email: 'awa@exemple.fr', actif: true },
  { _id: 'lea', prenom: 'Léa', email: 'lea@exemple.fr', actif: true },
  { _id: 'marc', prenom: 'Marc', email: 'marc@exemple.fr', actif: false },
  { _id: 'sans', prenom: 'Sans', email: 'pas-une-adresse', actif: true },
];

// Faux modèles : ils reproduisent le filtre { _id: { $in }, actif: true } de MongoDB
function fauxModeles(ticket = TICKET) {
  const requete = (valeur) => {
    const chaine = {
      select: () => chaine,
      populate: () => chaine,
      lean: async () => valeur,
    };
    return chaine;
  };
  return {
    Ticket: { findById: () => requete(ticket) },
    User: {
      find: (filtre) =>
        requete(COMPTES.filter((c) => filtre._id.$in.includes(c._id) && c.actif === filtre.actif)),
      findOne: (filtre) =>
        requete(COMPTES.find((c) => c._id === filtre._id && c.actif === filtre.actif) ?? null),
    },
  };
}

// Faux transport : garde les messages au lieu de les envoyer
function fauxTransport({ echecPour = [] } = {}) {
  const envoyes = [];
  return {
    envoyes,
    sendMail: async (message) => {
      if (echecPour.includes(message.to)) throw new Error('SMTP indisponible');
      envoyes.push(message);
    },
  };
}

describe('libellés des statuts', () => {
  it('sont les mêmes que ceux du client', () => {
    assert.deepEqual(LIBELLES_STATUT, libellesClient.LIBELLES_STATUT);
  });
});

describe('destinatairesStatut', () => {
  it('prévient le demandeur, les suiveurs et les personnes en copie, une seule fois chacun', () => {
    assert.deepEqual(destinatairesStatut(TICKET, 'gestionnaire'), ['awa', 'lea', 'marc']);
  });

  it('ne prévient pas l’auteur du changement', () => {
    // Le demandeur qui conteste son ticket sait déjà qu'il est rouvert
    assert.deepEqual(destinatairesStatut(TICKET, 'awa'), ['lea', 'marc']);
  });

  it('accepte un ticket sans suiveur ni copie', () => {
    assert.deepEqual(destinatairesStatut({ demandeur: 'awa' }, 'g1'), ['awa']);
  });
});

describe('comptesJoignables', () => {
  it('écarte les comptes désactivés et les adresses invalides', () => {
    assert.deepEqual(
      comptesJoignables(COMPTES).map((c) => c._id),
      ['awa', 'lea'],
    );
  });

  it('reconnaît une adresse valide', () => {
    assert.equal(adresseValide('awa@exemple.fr'), true);
    for (const adresse of ['', 'awa', 'awa@exemple', 'a b@exemple.fr', null, undefined]) {
      assert.equal(adresseValide(adresse), false, String(adresse));
    }
  });
});

describe('composerEmailStatut', () => {
  const lien = lienTicket('t1', 'http://localhost:5173/');

  it('construit le lien vers la fiche à partir de l’adresse du client', () => {
    assert.equal(lien, 'http://localhost:5173/tickets/t1');
  });

  it('donne la référence, le titre, le libellé du statut et le lien', () => {
    const { sujet, texte } = composerEmailStatut(TICKET, COMPTES[0], lien);
    assert.equal(sujet, '[VIGIE] VIG-0042 « VPN coupé » : En attente du demandeur');
    assert.match(texte, /^Bonjour Awa,/);
    assert.match(
      texte,
      /Le ticket VIG-0042 « VPN coupé » est passé au statut « En attente du demandeur »/,
    );
    assert.match(texte, /Voir le ticket : http:\/\/localhost:5173\/tickets\/t1/);
    // Jamais de valeur brute
    assert.doesNotMatch(`${sujet}${texte}`, /EN_ATTENTE_DEMANDEUR/);
  });

  it('précise le ticket principal d’un doublon abandonné', () => {
    const doublon = { ...TICKET, statut: 'ABANDONNE', doublonDe: { _id: 't0', numero: 40 } };
    const { texte } = composerEmailStatut(doublon, COMPTES[1], lien);
    assert.match(texte, /« Abandonné »/);
    assert.match(texte, /rattaché au ticket VIG-0040, que vous suivez désormais/);
  });

  it('ne contient que les données du destinataire', () => {
    const { texte } = composerEmailStatut(TICKET, COMPTES[1], lien);
    assert.doesNotMatch(texte, /Awa|awa@/);
  });
});

describe('composerEmailRelance', () => {
  const lien = 'http://localhost:5173/tickets/t1';

  it('demande sa réponse au demandeur d’un ticket en attente', () => {
    const { sujet, texte } = composerEmailRelance(TICKET, COMPTES[0], lien);
    assert.equal(sujet, '[VIGIE] VIG-0042 : le support attend votre réponse');
    assert.match(texte, /Le support attend votre réponse sur le ticket VIG-0042 « VPN coupé »/);
    assert.match(texte, /Voir le ticket : http:\/\/localhost:5173\/tickets\/t1/);
  });

  it('demande si le problème est résolu et donne la date limite de contestation', () => {
    const termine = { ...TICKET, statut: 'TERMINE', dateCloture: new Date(2026, 10, 20, 10) };
    const { sujet, texte } = composerEmailRelance(termine, COMPTES[0], lien);
    assert.equal(sujet, '[VIGIE] VIG-0042 : le problème est-il résolu ?');
    // 15 jours calendaires après la clôture
    assert.match(texte, /contester jusqu'au 5 déc\. 2026/);
  });

  it('n’envoie rien pour un ticket sorti des statuts relancés', () => {
    assert.equal(composerEmailRelance({ ...TICKET, statut: 'EN_COURS' }, COMPTES[0], lien), null);
  });
});

describe('envoyerEmailsStatut', () => {
  it('écrit aux personnes concernées actives, avec une adresse valide, sauf l’auteur', async () => {
    const transport = fauxTransport();
    const envoyes = await envoyerEmailsStatut('t1', 'gestionnaire', {
      modeles: fauxModeles(),
      transport,
    });
    assert.equal(envoyes, 2);
    assert.deepEqual(
      transport.envoyes.map((m) => m.to),
      ['awa@exemple.fr', 'lea@exemple.fr'],
    );
    assert.ok(transport.envoyes.every((m) => m.from && m.subject && m.text));
  });

  it('continue après l’échec d’un envoi, sans lever d’erreur', async (t) => {
    const journal = t.mock.method(console, 'error', () => {});
    const transport = fauxTransport({ echecPour: ['awa@exemple.fr'] });
    const envoyes = await envoyerEmailsStatut('t1', 'gestionnaire', {
      modeles: fauxModeles(),
      transport,
    });
    assert.equal(envoyes, 1);
    assert.deepEqual(
      transport.envoyes.map((m) => m.to),
      ['lea@exemple.fr'],
    );
    assert.equal(journal.mock.callCount(), 1);
  });

  it('ne lève pas d’erreur quand la base est indisponible', async (t) => {
    t.mock.method(console, 'error', () => {});
    const modeles = {
      ...fauxModeles(),
      Ticket: {
        findById: () => {
          throw new Error('base indisponible');
        },
      },
    };
    assert.equal(await envoyerEmailsStatut('t1', 'g1', { modeles, transport: fauxTransport() }), 0);
  });
});

describe('envoyerEmailRelance', () => {
  it('écrit au demandeur actif', async () => {
    const transport = fauxTransport();
    assert.equal(await envoyerEmailRelance('t1', 'awa', { modeles: fauxModeles(), transport }), 1);
    assert.equal(transport.envoyes[0].to, 'awa@exemple.fr');
    assert.match(transport.envoyes[0].subject, /le support attend votre réponse/);
  });

  it('n’écrit pas à un compte désactivé', async () => {
    const transport = fauxTransport();
    assert.equal(await envoyerEmailRelance('t1', 'marc', { modeles: fauxModeles(), transport }), 0);
    assert.equal(transport.envoyes.length, 0);
  });

  it('n’écrit pas si le ticket n’attend plus le demandeur', async () => {
    const transport = fauxTransport();
    const modeles = fauxModeles({ ...TICKET, statut: 'EN_COURS' });
    assert.equal(await envoyerEmailRelance('t1', 'awa', { modeles, transport }), 0);
  });
});
