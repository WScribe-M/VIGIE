
import { randomUUID } from 'node:crypto';
import { mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { ErreurHttp } from '../utils/ErreurHttp.js';

// VIGIE-35 : les fichiers sont stockés sur disque, jamais dans MongoDB.
// La base ne conserve que les informations nécessaires au téléchargement.

// Limites définies dans les critères d'acceptation de VIGIE-35.
export const TAILLE_MAX_FICHIER = 5 * 1024 * 1024;
export const NOMBRE_MAX_FICHIERS = 5;

// Les types MIME sont vérifiés en plus de l'extension.
// Certains navigateurs envoient application/octet-stream pour les fichiers .log.
export const TYPES_AUTORISES = {
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.pdf': ['application/pdf'],
  '.txt': ['text/plain'],
  '.log': ['text/plain', 'application/octet-stream'],
  '.csv': ['text/csv', 'application/vnd.ms-excel'],
  '.docx': [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ],
  '.xlsx': [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ],
};

// Chemin stable, indépendant du dossier depuis lequel Node.js est lancé.
const racineProjet = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

export const DOSSIER_PIECES_JOINTES = path.join(
  racineProjet,
  'uploads',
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
    throw new ErreurHttp(
      400,
      `Format de fichier non autorisé : ${extension || 'inconnu'}`,
    );
  }

  return extension;
}

// Multer n'accepte un fichier que si son extension et son MIME correspondent.
// L'identité et les droits sur le ticket seront vérifiés dans la route de lecture.
const stockage = multer.diskStorage({
  destination(req, fichier, callback) {
    mkdir(DOSSIER_PIECES_JOINTES, { recursive: true })
      .then(() => callback(null, DOSSIER_PIECES_JOINTES))
      .catch(callback);
  },

  filename(req, fichier, callback) {
    try {
      const extension = verifierTypeFichier(
        fichier.originalname,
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

  limits: {
    fileSize: TAILLE_MAX_FICHIER,
    files: NOMBRE_MAX_FICHIERS,
    fields: 10,
  },

  fileFilter(req, fichier, callback) {
    try {
      verifierTypeFichier(fichier.originalname, fichier.mimetype);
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
      next();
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
        next(new ErreurHttp(413, 'Chaque fichier doit faire au maximum 5 Mo'));
        return;
      }

      if (erreur.code === 'LIMIT_FILE_COUNT' || erreur.code === 'LIMIT_UNEXPECTED_FILE') {
        next(new ErreurHttp(400, 'Maximum 5 fichiers par ticket'));
        return;
      }

      next(new ErreurHttp(400, 'Envoi des fichiers invalide'));
      return;
    }

    next(erreur);
  });
}

// Transforme les fichiers Multer en métadonnées compatibles avec le schéma
// pieceJointeSchema du modèle Ticket.
export function metadonneesPiecesJointes(fichiers = []) {
  if (fichiers.length > NOMBRE_MAX_FICHIERS) {
    throw new ErreurHttp(400, 'Maximum 5 fichiers par ticket');
  }

  return fichiers.map((fichier) => {
    verifierTypeFichier(fichier.originalname, fichier.mimetype);

    if (fichier.size > TAILLE_MAX_FICHIER) {
      throw new ErreurHttp(413, 'Chaque fichier doit faire au maximum 5 Mo');
    }

    return {
      nomOriginal: path.win32.basename(fichier.originalname),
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
  if (
    typeof nomStocke !== 'string' ||
    !/^[0-9a-f-]{36}\.[a-z0-9]+$/i.test(nomStocke)
  ) {
    throw new ErreurHttp(404, 'Pièce jointe introuvable');
  }

  return path.join(DOSSIER_PIECES_JOINTES, nomStocke);
}
