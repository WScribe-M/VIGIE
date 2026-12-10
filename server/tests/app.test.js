import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const { app } = await import('../src/app.js');

// Serveur HTTP réel sur un port libre, sans base de données
let serveur;
let base;
before(async () => {
  serveur = app.listen(0);
  await new Promise((resolve) => serveur.once('listening', resolve));
  base = `http://localhost:${serveur.address().port}/api`;
});
after(() => serveur.close());

async function appeler(chemin, options = {}) {
  const reponse = await fetch(base + chemin, options);
  return { status: reponse.status, corps: await reponse.json() };
}

describe('routage de l’API', () => {
  it('/api/health est public', async () => {
    const { status, corps } = await appeler('/health');
    assert.equal(status, 200);
    assert.equal(corps.status, 'ok');
  });

  it('une adresse inconnue répond 404, même sans jeton', async () => {
    for (const chemin of ['/inconnue', '/login', '/auth/login']) {
      const { status, corps } = await appeler(chemin, { method: 'POST' });
      assert.equal(status, 404, chemin);
      assert.equal(corps.message, 'Route introuvable');
    }
  });

  it('la connexion appelée en GET répond 404 (seul POST existe)', async () => {
    const { status } = await appeler('/auth/connexion');
    assert.equal(status, 404);
  });

  it('/api/auth/moi exige un jeton (401)', async () => {
    const { status, corps } = await appeler('/auth/moi');
    assert.equal(status, 401);
    assert.equal(corps.message, 'Authentification requise');
  });

  it('le renouvellement du jeton exige un jeton valide (401)', async () => {
    const { status } = await appeler('/auth/renouveler', { method: 'POST' });
    assert.equal(status, 401);
    const invalide = await appeler('/auth/renouveler', {
      method: 'POST',
      headers: { Authorization: 'Bearer jeton-invalide' },
    });
    assert.equal(invalide.status, 401);
  });

  it('la connexion refuse un corps incomplet (400)', async () => {
    const { status } = await appeler('/auth/connexion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(status, 400);
  });

  it('un JSON mal formé répond 400 et non 500', async () => {
    const { status, corps } = await appeler('/auth/connexion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{oups',
    });
    assert.equal(status, 400);
    assert.equal(corps.message, 'Requête invalide');
  });
});

describe('documentation de l’API', () => {
  it('/api/docs affiche Swagger UI sans jeton', async () => {
    // Swagger UI redirige /api/docs vers /api/docs/ : fetch suit la redirection
    const reponse = await fetch(`${base}/docs`);
    assert.equal(reponse.status, 200);
    assert.match(reponse.headers.get('content-type'), /text\/html/);
  });

  it('/api/docs/openapi.json renvoie la spécification sans jeton', async () => {
    const { status, corps } = await appeler('/docs/openapi.json');
    assert.equal(status, 200);
    assert.match(corps.openapi, /^3\./);
  });
});

describe('droits sur /api/tickets (sans base : les middlewares répondent avant)', () => {
  const ID = '665a1f0c2b7e4a0000000001';
  const entetes = async (role) => {
    const { creerJeton } = await import('../src/services/jetonService.js');
    return {
      Authorization: `Bearer ${creerJeton({ _id: ID, role })}`,
      'Content-Type': 'application/json',
    };
  };

  it('exige un jeton (401)', async () => {
    assert.equal((await appeler('/tickets')).status, 401);
    assert.equal((await appeler('/tickets', { method: 'POST' })).status, 401);
  });

  it('le LECTEUR ne crée pas de ticket (403)', async () => {
    const { status } = await appeler('/tickets', {
      method: 'POST',
      headers: await entetes('LECTEUR'),
      body: '{}',
    });
    assert.equal(status, 403);
  });

  it('un CLIENT ne corrige pas le domaine (403)', async () => {
    const { status } = await appeler(`/tickets/${ID}/domaine`, {
      method: 'PATCH',
      headers: await entetes('CLIENT'),
      body: JSON.stringify({ domaine: 'RESEAU' }),
    });
    assert.equal(status, 403);
  });

  it('seul le support change le statut ou prend en charge (403 pour CLIENT et LECTEUR)', async () => {
    for (const role of ['CLIENT', 'LECTEUR']) {
      const statut = await appeler(`/tickets/${ID}/statut`, {
        method: 'PATCH',
        headers: await entetes(role),
        body: JSON.stringify({ statut: 'ABANDONNE', motif: 'test' }),
      });
      const prise = await appeler(`/tickets/${ID}/prise-en-charge`, {
        method: 'POST',
        headers: await entetes(role),
      });
      assert.equal(statut.status, 403, role);
      assert.equal(prise.status, 403, role);
    }
  });

  it('seul le support requalifie la priorité (403 pour CLIENT et LECTEUR)', async () => {
    for (const role of ['CLIENT', 'LECTEUR']) {
      const { status } = await appeler(`/tickets/${ID}/priorite`, {
        method: 'PATCH',
        headers: await entetes(role),
        body: JSON.stringify({ priorite: 'CRITIQUE', motif: 'Toute la comptabilité est bloquée' }),
      });
      assert.equal(status, 403, role);
    }
  });

  it('« Mes demandes » est réservée au CLIENT (403 pour le support et le LECTEUR)', async () => {
    for (const role of ['GESTIONNAIRE', 'ADMIN', 'LECTEUR']) {
      const { status } = await appeler('/tickets/mes-demandes', { headers: await entetes(role) });
      assert.equal(status, 403, role);
    }
  });

  it('seul le support marque un doublon (403 pour CLIENT et LECTEUR)', async () => {
    for (const role of ['CLIENT', 'LECTEUR']) {
      const recherche = await appeler(`/tickets/${ID}/principaux`, {
        headers: await entetes(role),
      });
      const rattachement = await appeler(`/tickets/${ID}/doublon`, {
        method: 'POST',
        headers: await entetes(role),
        body: JSON.stringify({ principalId: ID }),
      });
      assert.equal(recherche.status, 403, role);
      assert.equal(rattachement.status, 403, role);
    }
  });

  it('« À traiter » est réservée au support (403 pour un CLIENT)', async () => {
    const { status } = await appeler('/tickets/ma-file', { headers: await entetes('CLIENT') });
    assert.equal(status, 403);
  });

  it('les suggestions de doublons et « Je suis aussi concerné » sont réservées au CLIENT (403)', async () => {
    for (const role of ['GESTIONNAIRE', 'ADMIN', 'LECTEUR']) {
      const suggestions = await appeler('/tickets/similaires?titre=vpn', {
        headers: await entetes(role),
      });
      const rattachement = await appeler(`/tickets/${ID}/suiveurs`, {
        method: 'POST',
        headers: await entetes(role),
      });
      assert.equal(suggestions.status, 403, role);
      assert.equal(rattachement.status, 403, role);
    }
  });

  it('un titre de moins de 3 caractères ne propose aucun doublon, sans toucher à la base', async () => {
    const { status, corps } = await appeler('/tickets/similaires?titre=vp', {
      headers: await entetes('CLIENT'),
    });
    assert.equal(status, 200);
    assert.deepEqual(corps, []);
  });

  it('se déclarer concerné par un identifiant mal formé répond 404 sans toucher à la base', async () => {
    const { status } = await appeler('/tickets/abc/suiveurs', {
      method: 'POST',
      headers: await entetes('CLIENT'),
    });
    assert.equal(status, 404);
  });

  it('seul le support attribue un ticket (403 pour CLIENT et LECTEUR) ; la liste des gestionnaires est fermée au CLIENT', async () => {
    for (const role of ['CLIENT', 'LECTEUR']) {
      const attribution = await appeler(`/tickets/${ID}/technicien`, {
        method: 'PATCH',
        headers: await entetes(role),
        body: JSON.stringify({ technicienId: ID }),
      });
      assert.equal(attribution.status, 403, role);
    }
    // Le LECTEUR la lit pour le filtre « Technicien » de la liste (VIGIE-6) ; le CLIENT, non
    const liste = await appeler('/tickets/gestionnaires', { headers: await entetes('CLIENT') });
    assert.equal(liste.status, 403);
  });

  it('le LECTEUR ne commente pas (403) ; un commentaire vide répond 400 sans toucher à la base', async () => {
    const lecteur = await appeler(`/tickets/${ID}/commentaires`, {
      method: 'POST',
      headers: await entetes('LECTEUR'),
      body: JSON.stringify({ texte: 'Bonjour' }),
    });
    assert.equal(lecteur.status, 403);
    const vide = await appeler(`/tickets/${ID}/commentaires`, {
      method: 'POST',
      headers: await entetes('CLIENT'),
      body: JSON.stringify({ texte: '   ' }),
    });
    assert.equal(vide.status, 400);
  });

  it('le LECTEUR ne rouvre pas un ticket (403) ; un identifiant mal formé répond 404', async () => {
    const corps = JSON.stringify({ motif: 'L’envoi échoue toujours.' });
    const lecteur = await appeler(`/tickets/${ID}/reouverture`, {
      method: 'POST',
      headers: await entetes('LECTEUR'),
      body: corps,
    });
    assert.equal(lecteur.status, 403);
    const malForme = await appeler('/tickets/abc/reouverture', {
      method: 'POST',
      headers: await entetes('CLIENT'),
      body: corps,
    });
    assert.equal(malForme.status, 404);
  });

  it('une création invalide répond 400 sans toucher à la base', async () => {
    const { status, corps } = await appeler('/tickets', {
      method: 'POST',
      headers: await entetes('CLIENT'),
      body: JSON.stringify({ titre: 'VPN', priorite: 'CRITIQUE' }),
    });
    assert.equal(status, 400);
    assert.match(corps.message, /priorite/);
  });
});

describe('annuaire /api/utilisateurs/annuaire (VIGIE-14, sans base : les middlewares répondent avant)', () => {
  const entetes = async (role) => {
    const { creerJeton } = await import('../src/services/jetonService.js');
    return { Authorization: `Bearer ${creerJeton({ _id: '665a1f0c2b7e4a0000000001', role })}` };
  };

  it('exige un jeton (401)', async () => {
    assert.equal((await appeler('/utilisateurs/annuaire?q=lea')).status, 401);
  });

  it('l’annuaire est fermé au CLIENT et au LECTEUR (403)', async () => {
    for (const role of ['CLIENT', 'LECTEUR']) {
      const { status } = await appeler('/utilisateurs/annuaire?q=lea', {
        headers: await entetes(role),
      });
      assert.equal(status, 403, role);
    }
  });

  it('une recherche absente ou trop courte répond 400 sans toucher à la base', async () => {
    for (const q of ['', '?q=', '?q=a']) {
      const { status } = await appeler(`/utilisateurs/annuaire${q}`, {
        headers: await entetes('GESTIONNAIRE'),
      });
      assert.equal(status, 400, q);
    }
  });
});

describe('droits sur /api/utilisateurs (VIGIE-37, sans base : les middlewares répondent avant)', () => {
  const ID = '665a1f0c2b7e4a0000000001';
  const entetes = async (role) => {
    const { creerJeton } = await import('../src/services/jetonService.js');
    return {
      Authorization: `Bearer ${creerJeton({ _id: ID, role })}`,
      'Content-Type': 'application/json',
    };
  };

  it('exige un jeton (401)', async () => {
    assert.equal((await appeler('/utilisateurs')).status, 401);
  });

  it('seul un ADMIN liste, crée ou modifie un utilisateur (403 pour les autres rôles)', async () => {
    for (const role of ['CLIENT', 'GESTIONNAIRE', 'LECTEUR']) {
      const headers = await entetes(role);
      assert.equal((await appeler('/utilisateurs', { headers })).status, 403, role);
      const creation = await appeler('/utilisateurs', { method: 'POST', headers, body: '{}' });
      assert.equal(creation.status, 403, role);
      const modification = await appeler(`/utilisateurs/${ID}`, {
        method: 'PATCH',
        headers,
        body: '{"role":"ADMIN"}',
      });
      assert.equal(modification.status, 403, role);
    }
  });

  it('un ADMIN ne retire pas son propre rôle ni son compte (400), sans toucher à la base', async () => {
    const headers = await entetes('ADMIN');
    for (const corps of ['{"role":"CLIENT"}', '{"actif":false}']) {
      const { status } = await appeler(`/utilisateurs/${ID}`, {
        method: 'PATCH',
        headers,
        body: corps,
      });
      assert.equal(status, 400, corps);
    }
  });

  it('une création invalide répond 400 sans toucher à la base', async () => {
    const { status } = await appeler('/utilisateurs', {
      method: 'POST',
      headers: await entetes('ADMIN'),
      body: '{"prenom":"Léa","nom":"Martin","email":"pas-un-email","role":"CLIENT","motDePasse":"12345678"}',
    });
    assert.equal(status, 400);
  });
});

describe('droits sur /api/pilotage (VIGIE-24, sans base : les middlewares répondent avant)', () => {
  it('exige un jeton (401)', async () => {
    assert.equal((await appeler('/pilotage/delais')).status, 401);
  });

  it('les délais moyens sont fermés au CLIENT (403)', async () => {
    const { creerJeton } = await import('../src/services/jetonService.js');
    const { status } = await appeler('/pilotage/delais', {
      headers: {
        Authorization: `Bearer ${creerJeton({ _id: '665a1f0c2b7e4a0000000001', role: 'CLIENT' })}`,
      },
    });
    assert.equal(status, 403);
  });
});

describe('droits sur /api/notifications', () => {
  it('exige un jeton (401)', async () => {
    assert.equal((await appeler('/notifications')).status, 401);
    assert.equal((await appeler('/notifications/lues', { method: 'PATCH' })).status, 401);
  });

  it('un identifiant mal formé répond 404 sans toucher à la base', async () => {
    const { creerJeton } = await import('../src/services/jetonService.js');
    const { status } = await appeler('/notifications/abc/lu', {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${creerJeton({ _id: '665a1f0c2b7e4a0000000001', role: 'GESTIONNAIRE' })}`,
      },
    });
    assert.equal(status, 404);
  });
});

// VIGIE-32 : contrôle d'accès avant tout calcul en base.
describe('droits sur /api/pilotage/compteurs', () => {
  it('refuse un visiteur (401) et un CLIENT (403)', async () => {
    assert.equal((await appeler('/pilotage/compteurs')).status, 401);
    const { creerJeton } = await import('../src/services/jetonService.js');
    const { status } = await appeler('/pilotage/compteurs', {
      headers: {
        Authorization: 'Bearer ' + creerJeton({ _id: '665a1f0c2b7e4a0000000001', role: 'CLIENT' }),
      },
    });
    assert.equal(status, 403);
  });
});

describe('état des services /api/services (VIGIE-42, sans base : les middlewares répondent avant)', () => {
  const ID = '665a1f0c2b7e4a0000000001';
  const entetes = async (role) => {
    const { creerJeton } = await import('../src/services/jetonService.js');
    return {
      Authorization: `Bearer ${creerJeton({ _id: ID, role })}`,
      'Content-Type': 'application/json',
    };
  };
  const changer = async (role, corps) =>
    appeler(`/services/${ID}/etat`, {
      method: 'PATCH',
      headers: await entetes(role),
      body: JSON.stringify(corps),
    });

  it('exige un jeton (401)', async () => {
    assert.equal((await appeler('/services/etat')).status, 401);
    assert.equal((await appeler(`/services/${ID}/etat`, { method: 'PATCH' })).status, 401);
  });

  it('CLIENT et LECTEUR ne changent pas l’état d’un service (403)', async () => {
    for (const role of ['CLIENT', 'LECTEUR']) {
      const { status } = await changer(role, { etat: 'PERTURBE', message: 'Coupure' });
      assert.equal(status, 403, role);
    }
  });

  it('les pannes probables sont réservées au support (403 pour CLIENT et LECTEUR)', async () => {
    for (const role of ['CLIENT', 'LECTEUR']) {
      const { status } = await appeler('/services/pannes', { headers: await entetes(role) });
      assert.equal(status, 403, role);
    }
  });

  it('le message public est obligatoire (400 avant toute lecture en base)', async () => {
    for (const role of ['GESTIONNAIRE', 'ADMIN']) {
      const { status, corps } = await changer(role, { etat: 'PERTURBE', message: ' ' });
      assert.equal(status, 400, role);
      assert.equal(corps.message, 'Le message public est obligatoire');
    }
  });
});
