import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  commentairesVisibles,
  filtreTicketsVisibles,
  peutVoirNotesInternes,
  peutVoirTicket,
} from '../../src/services/visibiliteService.js';

const ticket = { demandeur: 'demandeur', suiveurs: ['suiveur'], enCopie: ['copie'] };

describe('peutVoirTicket', () => {
  for (const role of ['GESTIONNAIRE', 'ADMIN', 'LECTEUR']) {
    it(`${role} voit tous les tickets`, () => {
      assert.equal(peutVoirTicket({ id: 'autre', role }, ticket), true);
    });
  }

  it('le CLIENT demandeur voit son ticket', () => {
    assert.equal(peutVoirTicket({ id: 'demandeur', role: 'CLIENT' }, ticket), true);
  });

  it('le CLIENT suiveur ou en copie voit le ticket', () => {
    assert.equal(peutVoirTicket({ id: 'suiveur', role: 'CLIENT' }, ticket), true);
    assert.equal(peutVoirTicket({ id: 'copie', role: 'CLIENT' }, ticket), true);
  });

  it('un autre CLIENT ne voit pas le ticket', () => {
    assert.equal(peutVoirTicket({ id: 'autre', role: 'CLIENT' }, ticket), false);
  });

  it('fonctionne avec des documents peuplés (populate) et des ObjectId', () => {
    const peuple = {
      demandeur: { _id: { toString: () => 'demandeur' } },
      suiveurs: [{ _id: 'suiveur' }],
      enCopie: [],
    };
    assert.equal(peutVoirTicket({ id: 'demandeur', role: 'CLIENT' }, peuple), true);
    assert.equal(peutVoirTicket({ id: 'suiveur', role: 'CLIENT' }, peuple), true);
    assert.equal(peutVoirTicket({ id: 'autre', role: 'CLIENT' }, peuple), false);
  });
});

describe('filtreTicketsVisibles', () => {
  it("n'ajoute aucun filtre pour GESTIONNAIRE, ADMIN et LECTEUR", () => {
    for (const role of ['GESTIONNAIRE', 'ADMIN', 'LECTEUR']) {
      assert.deepEqual(filtreTicketsVisibles({ id: 'x', role }), {});
    }
  });

  it('limite le CLIENT à ses tickets, ceux suivis et ceux en copie', () => {
    assert.deepEqual(filtreTicketsVisibles({ id: 'moi', role: 'CLIENT' }), {
      $or: [{ demandeur: 'moi' }, { suiveurs: 'moi' }, { enCopie: 'moi' }],
    });
  });
});

// Notes internes (VIGIE-47) : jamais lues par un CLIENT, même demandeur ou suiveur
describe('commentairesVisibles', () => {
  const commentaires = [
    { _id: 'c1', texte: 'Bonjour', interne: false },
    { _id: 'c2', texte: 'Même cause que l’incident du 3 nov.', interne: true },
    // Commentaire enregistré avant VIGIE-47, sans le champ : public
    { _id: 'c3', texte: 'Merci' },
  ];

  it('retire les notes internes pour un CLIENT', () => {
    const visibles = commentairesVisibles(commentaires, { id: 'demandeur', role: 'CLIENT' });
    assert.deepEqual(
      visibles.map((c) => c._id),
      ['c1', 'c3'],
    );
  });

  it('garde les notes internes pour GESTIONNAIRE, ADMIN et LECTEUR', () => {
    for (const role of ['GESTIONNAIRE', 'ADMIN', 'LECTEUR']) {
      assert.equal(peutVoirNotesInternes({ id: 'x', role }), true, role);
      assert.equal(commentairesVisibles(commentaires, { id: 'x', role }).length, 3, role);
    }
  });

  it('un rôle inconnu ou absent ne voit pas les notes : liste des rôles autorisés', () => {
    for (const role of [undefined, 'INVITE', 'client']) {
      assert.equal(peutVoirNotesInternes({ id: 'x', role }), false, String(role));
      assert.equal(commentairesVisibles(commentaires, { id: 'x', role }).length, 2);
    }
  });

  it('accepte une liste absente', () => {
    assert.deepEqual(commentairesVisibles(undefined, { id: 'x', role: 'CLIENT' }), []);
  });
});
