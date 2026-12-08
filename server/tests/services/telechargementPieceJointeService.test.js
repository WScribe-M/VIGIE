import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import mongoose from 'mongoose';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const { Ticket } = await import('../../src/models/index.js');
const { trouverPieceJointe } =
  await import('../../src/services/telechargementPieceJointeService.js');

const TICKET_ID = new mongoose.Types.ObjectId().toString();
const PIECE_ID = new mongoose.Types.ObjectId().toString();
const UTILISATEUR = { id: new mongoose.Types.ObjectId().toString(), role: 'CLIENT' };
const sansBase = (resultat) => ({
  select() {
    return this;
  },
  async lean() {
    return resultat;
  },
});

afterEach(() => mock.restoreAll());

describe('VIGIE-35 : téléchargement et confidentialité', () => {
  it('refuse un identifiant de ticket invalide sans requête', async () => {
    const recherche = mock.method(Ticket, 'findOne', () => {
      throw new Error('appel interdit');
    });
    await assert.rejects(trouverPieceJointe('invalide', PIECE_ID, UTILISATEUR), { status: 404 });
    assert.equal(recherche.mock.callCount(), 0);
  });

  it('refuse un identifiant de pièce jointe invalide sans requête', async () => {
    const recherche = mock.method(Ticket, 'findOne', () => {
      throw new Error('appel interdit');
    });
    await assert.rejects(trouverPieceJointe(TICKET_ID, 'invalide', UTILISATEUR), { status: 404 });
    assert.equal(recherche.mock.callCount(), 0);
  });

  it('ne révèle rien pour un ticket absent ou invisible', async () => {
    const recherche = mock.method(Ticket, 'findOne', () => sansBase(null));
    await assert.rejects(trouverPieceJointe(TICKET_ID, PIECE_ID, UTILISATEUR), { status: 404 });
    assert.equal(recherche.mock.callCount(), 1);
    const filtre = recherche.mock.calls[0].arguments[0];
    assert.equal(filtre._id, TICKET_ID);
    assert.ok(filtre.$or, 'la requête doit inclure un filtre de visibilité CLIENT');
  });

  it('refuse une pièce jointe inconnue d’un ticket visible', async () => {
    mock.method(Ticket, 'findOne', () => sansBase({ piecesJointes: [] }));
    await assert.rejects(trouverPieceJointe(TICKET_ID, PIECE_ID, UTILISATEUR), { status: 404 });
  });

  it('refuse un fichier absent du disque', async () => {
    mock.method(Ticket, 'findOne', () =>
      sansBase({
        piecesJointes: [
          {
            _id: PIECE_ID,
            nomStocke: '123e4567-e89b-42d3-a456-426614174000.pdf',
            nomOriginal: 'document.pdf',
          },
        ],
      }),
    );
    await assert.rejects(trouverPieceJointe(TICKET_ID, PIECE_ID, UTILISATEUR), { status: 404 });
  });
});
