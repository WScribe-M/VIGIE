import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  verifierTypeFichier,
  metadonneesPiecesJointes,
  cheminPieceJointe,
  TAILLE_MAX_FICHIER,
} from '../../src/services/pieceJointeService.js';

describe('VIGIE-35 : validation des pièces jointes', () => {
  it('accepte les extensions et MIME correspondants', () => {
    assert.equal(verifierTypeFichier('capture.png', 'image/png'), '.png');
    assert.equal(verifierTypeFichier('rapport.pdf', 'application/pdf'), '.pdf');
    assert.equal(verifierTypeFichier('erreur.log', 'text/plain'), '.log');
  });

  it('refuse une extension dangereuse', () => {
    assert.throws(() => verifierTypeFichier('script.exe', 'application/octet-stream'), {
      status: 400,
    });
  });

  it('refuse une extension dont le MIME ne correspond pas', () => {
    assert.throws(() => verifierTypeFichier('image.png', 'application/pdf'), {
      status: 400,
    });
  });

  it('refuse plus de cinq fichiers', () => {
    assert.throws(() => metadonneesPiecesJointes(Array(6).fill({})), {
      status: 400,
    });
  });

  it('refuse un fichier trop volumineux', () => {
    assert.throws(() => metadonneesPiecesJointes([{
      originalname: 'test.png',
      mimetype: 'image/png',
      filename: '11111111-1111-4111-8111-111111111111.png',
      size: TAILLE_MAX_FICHIER + 1,
    }]), { status: 413 });
  });

  it('refuse les noms stockés contenant des chemins', () => {
    assert.throws(() => cheminPieceJointe('../secret.txt'), {
      status: 404,
    });
  });
});