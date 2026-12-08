import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import dotenv from 'dotenv';
import { ErreurHttp } from '../utils/ErreurHttp.js';

// VIGIE-35 : les fichiers sont stockés sur disque, jamais dans MongoDB.
// La base ne conserve que les informations nécessaires au téléchargement.

// Charge uniquement les paramètres de l'upload, sans exiger une connexion MongoDB.
const racineProjet = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
dotenv.config({ path: path.join(racineProjet, '.env'), quiet: true });

// Limites définies dans les critères d'acceptation de VIGIE-35.
function entierPositif(nom, valeur) {
  const nombre = Number(valeur);
  if (!Number.isSafeInteger(nombre) || nombre <= 0) {
    throw new Error(`${nom} doit être un entier positif`);
  }
  return nombre;
}

export const TAILLE_MAX_FICHIER =
  entierPositif('UPLOAD_MAX_SIZE_MB', process.env.UPLOAD_MAX_SIZE_MB ?? '5') * 1024 * 1024;
export const NOMBRE_MAX_FICHIERS = entierPositif(
  'UPLOAD_MAX_FILES',
  process.env.UPLOAD_MAX_FILES ?? '5',
);

// Les types MIME sont vérifiés en plus de l'extension.
// Certains navigateurs envoient application/octet-stream pour les fichiers .log.
export const TYPES_AUTORISES = {
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.pdf': ['application/pdf'],
  '.txt': ['text/plain'],
  '.log': ['text/plain', 'application/octet-stream'],
  '.csv': ['text/csv', 'text/plain', 'application/csv', 'application/vnd.ms-excel'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
};

// Chemin stable, indépendant du dossier depuis lequel Node.js est lancé.
export const DOSSIER_PIECES_JOINTES = path.resolve(
  racineProjet,
  process.env.UPLOAD_DIR ?? 'uploads',
  'tickets',
);

// Vérification métier testable sans lancer Multer.
export function verifierTypeFichier(nom, typeMime) {
  if (typeof nom !== 'string' || typeof typeMime !== 'string') {
    throw new ErreurHttp(400, 'Fichier invalide');
  }

  const extension = path.extname(nom).toLowerCase();
  const types = TYPES_AUTORISES[extension];

  if (!types || !types.includes(typeMime.toLowerCase())) {
    throw new ErreurHttp(400, `Format de fichier non autorisé : ${extension || 'inconnu'}`);
  }

  return extension;
}

// Multer n'accepte un fichier que si son extension et son MIME correspondent.
// L'identité et les droits sur le ticket seront vérifiés dans la route de lecture.
// Répare uniquement les noms présentant les séquences de mojibake fréquentes.
export function nomOriginalUtf8(nom) {
  if (!/[ÃÂâ][\x80-\xbf]/u.test(nom)) return nom;
  const converti = Buffer.from(nom, 'latin1').toString('utf8');
  return converti.includes('\uFFFD') ? nom : converti;
}

function verifierSignature(nom, contenu) {
  const extension = path.extname(nom).toLowerCase();
  const debute = (signature) => contenu.subarray(0, signature.length).equals(signature);
  const signatureValide = {
    '.png': () => debute(Buffer.from('89504e470d0a1a0a', 'hex')),
    '.jpg': () => debute(Buffer.from('ffd8ff', 'hex')),
    '.jpeg': () => debute(Buffer.from('ffd8ff', 'hex')),
    '.pdf': () => debute(Buffer.from('%PDF-')),
    '.docx': () => verifierOfficeZip(contenu, 'word/document.xml'),
    '.xlsx': () => verifierOfficeZip(contenu, 'xl/workbook.xml'),
    '.txt': () => verifierTexte(contenu),
    '.log': () => verifierTexte(contenu),
    '.csv': () => verifierTexte(contenu),
  }[extension];
  if (!signatureValide?.()) {
    throw new ErreurHttp(400, 'Le contenu du fichier ne correspond pas à son format');
  }
}

// Vérification des noms dans le répertoire central ZIP : un simple en-tête PK ne suffit pas.
function verifierOfficeZip(contenu, entreeAttendue) {
  if (!contenu.subarray(0, 4).equals(Buffer.from('504b0304', 'hex'))) return false;
  const debut = Math.max(0, contenu.length - 65557);
  let fin = -1;
  for (let i = contenu.length - 22; i >= debut; i -= 1) {
    if (
      contenu.readUInt32LE(i) === 0x06054b50 &&
      i + 22 + contenu.readUInt16LE(i + 20) === contenu.length
    ) {
      fin = i;
      break;
    }
  }
  if (fin < 0) return false;
  const nombre = contenu.readUInt16LE(fin + 10);
  const taille = contenu.readUInt32LE(fin + 12);
  let position = contenu.readUInt32LE(fin + 16);
  if (nombre > 10000 || position + taille > fin) return false;
  const noms = new Set();
  for (let i = 0; i < nombre; i += 1) {
    if (position + 46 > fin || contenu.readUInt32LE(position) !== 0x02014b50) return false;
    const longueur = contenu.readUInt16LE(position + 28);
    const extra = contenu.readUInt16LE(position + 30);
    const commentaire = contenu.readUInt16LE(position + 32);
    if (position + 46 + longueur + extra + commentaire > fin) return false;
    noms.add(contenu.toString('utf8', position + 46, position + 46 + longueur));
    position += 46 + longueur + extra + commentaire;
  }
  return noms.has('[Content_Types].xml') && noms.has(entreeAttendue);
}

function verifierTexte(contenu) {
  if (contenu.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(contenu);
    return true;
  } catch {
    return false;
  }
}

export async function verifierContenuFichiers(fichiers = []) {
  for (const fichier of fichiers) {
    verifierSignature(fichier.originalname, await readFile(fichier.path));
  }
}

const stockage = multer.diskStorage({
  destination(req, fichier, callback) {
    mkdir(DOSSIER_PIECES_JOINTES, { recursive: true })
      .then(() => callback(null, DOSSIER_PIECES_JOINTES))
      .catch(callback);
  },

  filename(req, fichier, callback) {
    try {
      const extension = verifierTypeFichier(
        nomOriginalUtf8(fichier.originalname),
        fichier.mimetype,
      );

      // UUID : aucun nom fourni par l'utilisateur ne devient un chemin serveur.
      callback(null, `${randomUUID()}${extension}`);
    } catch (erreur) {
      callback(erreur);
    }
  },
});

const upload = multer({
  storage: stockage,
  defParamCharset: 'utf8',

  limits: {
    fileSize: TAILLE_MAX_FICHIER,
    files: NOMBRE_MAX_FICHIERS,
    fields: 10,
  },

  fileFilter(req, fichier, callback) {
    try {
      verifierTypeFichier(nomOriginalUtf8(fichier.originalname), fichier.mimetype);
      callback(null, true);
    } catch (erreur) {
      callback(erreur);
    }
  },
}).array('piecesJointes', NOMBRE_MAX_FICHIERS);

// Middleware de réception des fichiers : utilisé uniquement sur la création
// d'un ticket. Les requêtes JSON classiques continuent de fonctionner.
export function recevoirPiecesJointes(req, res, next) {
  upload(req, res, async (erreur) => {
    if (!erreur) {
      try {
        for (const fichier of req.files ?? []) {
          fichier.originalname = nomOriginalUtf8(fichier.originalname);
        }
        await verifierContenuFichiers(req.files);
        next();
      } catch (verificationErreur) {
        await nettoyerFichiers(req.files);
        next(verificationErreur);
      }
      return;
    }

    // Un échec pendant l'envoi ne doit pas laisser de fichiers sur disque.
    try {
      await nettoyerFichiers(req.files);
    } catch (erreurNettoyage) {
      console.error('Nettoyage des pièces jointes impossible', erreurNettoyage);
    }

    if (erreur instanceof multer.MulterError) {
      if (erreur.code === 'LIMIT_FILE_SIZE') {
        next(
          new ErreurHttp(
            400,
            `Chaque fichier doit faire au maximum ${TAILLE_MAX_FICHIER / 1024 / 1024} Mo`,
          ),
        );
        return;
      }

      if (erreur.code === 'LIMIT_FILE_COUNT' || erreur.code === 'LIMIT_UNEXPECTED_FILE') {
        next(new ErreurHttp(400, `Maximum ${NOMBRE_MAX_FICHIERS} fichiers par ticket`));
        return;
      }

      next(new ErreurHttp(400, 'Envoi des fichiers invalide'));
      return;
    }

    next(erreur instanceof ErreurHttp ? erreur : new ErreurHttp(400, 'Envoi multipart invalide'));
  });
}

// Transforme les fichiers Multer en métadonnées compatibles avec le schéma
// pieceJointeSchema du modèle Ticket.
export function metadonneesPiecesJointes(fichiers = []) {
  if (fichiers.length > NOMBRE_MAX_FICHIERS) {
    throw new ErreurHttp(400, `Maximum ${NOMBRE_MAX_FICHIERS} fichiers par ticket`);
  }

  return fichiers.map((fichier) => {
    verifierTypeFichier(nomOriginalUtf8(fichier.originalname), fichier.mimetype);

    if (fichier.size > TAILLE_MAX_FICHIER) {
      throw new ErreurHttp(
        400,
        `Chaque fichier doit faire au maximum ${TAILLE_MAX_FICHIER / 1024 / 1024} Mo`,
      );
    }

    return {
      nomOriginal: path.win32.basename(nomOriginalUtf8(fichier.originalname)),
      nomStocke: fichier.filename,
      typeMime: fichier.mimetype,
      taille: fichier.size,
    };
  });
}

// Utilisé si l'API refuse de créer le ticket après avoir reçu ses fichiers.
// On ignore ENOENT : le fichier a peut-être déjà été effacé.
export async function nettoyerFichiers(fichiers = []) {
  await Promise.all(
    (fichiers ?? []).map(async (fichier) => {
      if (!fichier.filename) return;

      // Seuls les noms générés par notre serveur sont acceptés.
      const nom = fichier.filename;
      if (!/^[0-9a-f-]{36}\.[a-z0-9]+$/i.test(nom)) return;

      try {
        await unlink(path.join(DOSSIER_PIECES_JOINTES, nom));
      } catch (erreur) {
        if (erreur.code !== 'ENOENT') throw erreur;
      }
    }),
  );
}

// Construit un chemin depuis un nom stocké en base, jamais depuis une valeur
// envoyée directement dans une URL par l'utilisateur.
export function cheminPieceJointe(nomStocke) {
  if (typeof nomStocke !== 'string' || !/^[0-9a-f-]{36}\.[a-z0-9]+$/i.test(nomStocke)) {
    throw new ErreurHttp(404, 'Pièce jointe introuvable');
  }

  return path.join(DOSSIER_PIECES_JOINTES, nomStocke);
}
