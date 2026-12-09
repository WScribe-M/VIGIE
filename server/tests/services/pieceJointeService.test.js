import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

// Le service lit ses limites dans la configuration : variables minimales avant l'import
process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const {
  verifierTypeFichier,
  verifierContenuFichiers,
  metadonneesPiecesJointes,
  cheminPieceJointe,
  TAILLE_MAX_FICHIER,
} = await import('../../src/services/pieceJointeService.js');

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
});

describe('VIGIE-35 : fichiers texte Windows', () => {
  it('accepte un CSV encodé en Windows-1252 (Excel)', async () => {
    const dossier = await mkdtemp(path.join(os.tmpdir(), 'vigie35-csv-'));
    try {
      const chemin = path.join(dossier, 'export.csv');
      await writeFile(
        chemin,
        Buffer.from([
          0x41, 0x6e, 0x64, 0x72, 0xe9, 0x3b, 0x4f, 0x72, 0x6c, 0xe9, 0x61, 0x6e, 0x73, 0x0d, 0x0a,
        ]),
      );
      await verifierContenuFichiers([{ path: chemin, originalname: 'export.csv' }]);
    } finally {
      await rm(dossier, { recursive: true, force: true });
    }
  });

  it('accepte un fichier LOG UTF-16 avec BOM', async () => {
    const dossier = await mkdtemp(path.join(os.tmpdir(), 'vigie35-log-'));
    try {
      const chemin = path.join(dossier, 'trace.log');
      await writeFile(
        chemin,
        Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Erreur : Orléans\r\n', 'utf16le')]),
      );
      await verifierContenuFichiers([{ path: chemin, originalname: 'trace.log' }]);
    } finally {
      await rm(dossier, { recursive: true, force: true });
    }
  });

  it('accepte un journal copié depuis un terminal en couleur (codes ANSI)', async () => {
    const dossier = await mkdtemp(path.join(os.tmpdir(), 'vigie35-ansi-'));
    try {
      const chemin = path.join(dossier, 'terminal.log');
      await writeFile(chemin, '\x1b[31mERREUR\x1b[0m connexion VPN refusée\n'.repeat(3));
      await verifierContenuFichiers([{ path: chemin, originalname: 'terminal.log' }]);
    } finally {
      await rm(dossier, { recursive: true, force: true });
    }
  });

  it('refuse un fichier manifestement binaire renommé en TXT', async () => {
    const dossier = await mkdtemp(path.join(os.tmpdir(), 'vigie35-bin-'));
    try {
      const chemin = path.join(dossier, 'faux.txt');
      await writeFile(chemin, Buffer.from([0x00, 0x01, 0xff, 0x00, 0x11, 0x03, 0x08, 0x00]));
      await assert.rejects(verifierContenuFichiers([{ path: chemin, originalname: 'faux.txt' }]), {
        status: 400,
      });
    } finally {
      await rm(dossier, { recursive: true, force: true });
    }
  });
});
