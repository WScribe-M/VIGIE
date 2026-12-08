import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  verifierTypeFichier,
  verifierContenuFichiers,
  nomOriginalUtf8,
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
    assert.throws(
      () =>
        metadonneesPiecesJointes([
          {
            originalname: 'test.png',
            mimetype: 'image/png',
            filename: '11111111-1111-4111-8111-111111111111.png',
            size: TAILLE_MAX_FICHIER + 1,
          },
        ]),
      { status: 400 },
    );
  });

  it('refuse les noms stockés contenant des chemins', () => {
    assert.throws(() => cheminPieceJointe('../secret.txt'), {
      status: 404,
    });
  });
});

describe('VIGIE-35 : signatures réelles', () => {
  it('refuse un PDF renommé en PNG', async () => {
    const dossier = await mkdtemp(path.join(os.tmpdir(), 'vigie35-'));
    try {
      const chemin = path.join(dossier, 'image.png');
      await writeFile(chemin, '%PDF-1.7\n');
      await assert.rejects(
        verifierContenuFichiers([
          {
            path: chemin,
            originalname: 'image.png',
            mimetype: 'image/png',
          },
        ]),
        { status: 400 },
      );
    } finally {
      await rm(dossier, { recursive: true, force: true });
    }
  });

  it('accepte une signature PNG conforme', async () => {
    const dossier = await mkdtemp(path.join(os.tmpdir(), 'vigie35-'));
    try {
      const chemin = path.join(dossier, 'image.png');
      await writeFile(chemin, Buffer.from('89504e470d0a1a0a00000000', 'hex'));
      await verifierContenuFichiers([{ path: chemin, originalname: 'image.png' }]);
    } finally {
      await rm(dossier, { recursive: true, force: true });
    }
  });

  it('ne prend pas une fausse archive Office pour un document', async () => {
    const dossier = await mkdtemp(path.join(os.tmpdir(), 'vigie35-'));
    try {
      const chemin = path.join(dossier, 'document.docx');
      await writeFile(chemin, Buffer.from('504b0304', 'hex'));
      await assert.rejects(
        verifierContenuFichiers([{ path: chemin, originalname: 'document.docx' }]),
        { status: 400 },
      );
    } finally {
      await rm(dossier, { recursive: true, force: true });
    }
  });

  it('préserve les accents et répare le mojibake latin1', () => {
    assert.equal(nomOriginalUtf8('écran.png'), 'écran.png');
    assert.equal(nomOriginalUtf8('Ã©cran.png'), 'écran.png');
  });
});
