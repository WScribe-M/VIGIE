import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { STATUTS } from '../../src/models/constantes.js';
import {
  clotureMinPourNoter,
  dateLimiteContestation,
  dateLimiteSatisfaction,
  DELAI_MODIFICATION_SATISFACTION_MINUTES,
  DELAI_SATISFACTION_JOURS,
  peutContester,
  peutModifierNote,
  peutNoter,
  premiereNoteMinPourModifier,
  TRANSITIONS,
  transitionsDuMenu,
  verifierChangement,
  verifierReouverture,
} from '../../src/services/statutService.js';

const RESOLUTION = { cause: 'Certificat VPN expiré', solution: 'Certificat renouvelé' };

// Attend un refus 400, avec un message qui contient `texte`
function refuse(depuis, vers, donnees, texte) {
  assert.throws(
    () => verifierChangement(depuis, vers, donnees),
    (err) => {
      assert.equal(err.status, 400);
      if (texte) assert.match(err.message, texte);
      return true;
    },
  );
}

describe('table des transitions (cadrage 3.1)', () => {
  it('couvre exactement les statuts de constantes.js', () => {
    assert.deepEqual(Object.keys(TRANSITIONS).sort(), [...STATUTS].sort());
    for (const destinations of Object.values(TRANSITIONS)) {
      for (const statut of destinations) assert.ok(STATUTS.includes(statut), statut);
    }
  });

  it('ne revient jamais vers NOUVEAU', () => {
    for (const destinations of Object.values(TRANSITIONS)) {
      assert.ok(!destinations.includes('NOUVEAU'));
    }
  });

  it('ABANDONNE est définitif', () => {
    assert.deepEqual(TRANSITIONS.ABANDONNE, []);
    assert.deepEqual(transitionsDuMenu('ABANDONNE'), []);
  });

  it('le menu propose les transitions sans celles qui ont leur propre action', () => {
    assert.deepEqual(transitionsDuMenu('NOUVEAU'), ['ABANDONNE']); // EN_COURS = prise en charge
    assert.deepEqual(transitionsDuMenu('EN_COURS'), [
      'EN_ATTENTE_DEMANDEUR',
      'TERMINE',
      'ABANDONNE',
    ]);
    assert.deepEqual(transitionsDuMenu('EN_ATTENTE_DEMANDEUR'), [
      'EN_COURS',
      'TERMINE',
      'ABANDONNE',
    ]);
    assert.deepEqual(transitionsDuMenu('TERMINE'), []); // réouverture : « Rouvrir le ticket » (VIGIE-30)
  });
});

describe('verifierChangement', () => {
  it('accepte une transition autorisée, avec un motif facultatif', () => {
    assert.deepEqual(verifierChangement('EN_COURS', 'EN_ATTENTE_DEMANDEUR'), { motif: undefined });
    assert.deepEqual(
      verifierChangement('EN_ATTENTE_DEMANDEUR', 'EN_COURS', { motif: '  Réponse reçue  ' }),
      { motif: 'Réponse reçue' },
    );
  });

  it('refuse une transition non autorisée (400)', () => {
    refuse('ABANDONNE', 'EN_COURS', {}, /non autorisée/);
    refuse('EN_COURS', 'NOUVEAU', {}, /non autorisée/);
    refuse('TERMINE', 'ABANDONNE', {}, /non autorisée/);
    refuse('EN_COURS', 'EN_COURS', {}, /non autorisée/);
  });

  it('refuse un statut inconnu', () => {
    refuse('EN_COURS', 'FERME', {}, /Statut invalide/);
    refuse('EN_COURS', undefined, {}, /Statut invalide/);
  });

  it('renvoie vers la bonne action pour la prise en charge et la réouverture', () => {
    refuse('NOUVEAU', 'EN_COURS', {}, /Prendre en charge/);
    refuse('TERMINE', 'EN_COURS', {}, /Rouvrir le ticket/);
  });

  it('exige un motif pour abandonner', () => {
    refuse('EN_COURS', 'ABANDONNE', {}, /Motif obligatoire/);
    refuse('NOUVEAU', 'ABANDONNE', { motif: '   ' }, /Motif obligatoire/);
    assert.deepEqual(verifierChangement('NOUVEAU', 'ABANDONNE', { motif: 'Doublon de VIG-0042' }), {
      motif: 'Doublon de VIG-0042',
    });
  });

  it('abandonner ne demande ni cause ni solution (VIGIE-44)', () => {
    const resultat = verifierChangement('EN_COURS', 'ABANDONNE', { motif: 'Demande annulée' });
    assert.equal(resultat.resolution, undefined);
  });

  it('exige la cause et la solution pour terminer (VIGIE-44)', () => {
    refuse('EN_COURS', 'TERMINE', {}, /Cause obligatoire/);
    refuse('EN_COURS', 'TERMINE', { cause: 'Certificat expiré' }, /Solution obligatoire/);
    assert.deepEqual(verifierChangement('EN_COURS', 'TERMINE', RESOLUTION).resolution, RESOLUTION);
  });

  it('limite la cause, la solution et le motif à 500 caractères', () => {
    const long = 'x'.repeat(501);
    refuse('EN_COURS', 'TERMINE', { ...RESOLUTION, cause: long }, /500/);
    refuse('EN_COURS', 'TERMINE', { ...RESOLUTION, solution: long }, /500/);
    refuse('EN_COURS', 'ABANDONNE', { motif: long }, /500/);
    assert.ok(verifierChangement('EN_COURS', 'ABANDONNE', { motif: 'x'.repeat(500) }));
  });

  it('refuse un texte qui n’est pas une chaîne', () => {
    refuse('EN_COURS', 'TERMINE', { cause: { $ne: null }, solution: 'ok' }, /texte attendu/);
  });
});

describe('Contestation et réouverture (VIGIE-30)', () => {
  const DEMANDEUR = { id: '665a1f0c2b7e4a0000000001', role: 'CLIENT' };
  const SUIVEUR = { id: '665a1f0c2b7e4a0000000009', role: 'CLIENT' };
  const GESTIONNAIRE = { id: '665a1f0c2b7e4a0000000002', role: 'GESTIONNAIRE' };
  const MOTIF = 'L’envoi échoue toujours vers l’extérieur.';
  const cloture = new Date(2026, 10, 14, 9, 30);
  const termine = { statut: 'TERMINE', demandeur: DEMANDEUR.id, dateCloture: cloture };
  const apres = (jours, minutes = 0) =>
    new Date(cloture.getTime() + jours * 24 * 3600 * 1000 + minutes * 60 * 1000);

  // Attend une erreur HTTP de statut `status`, avec un message qui contient `texte`
  function refuseReouverture(ticket, donnees, utilisateur, maintenant, status, texte) {
    assert.throws(
      () => verifierReouverture(ticket, donnees, utilisateur, maintenant),
      (err) => {
        assert.equal(err.status, status);
        if (texte) assert.match(err.message, texte);
        return true;
      },
    );
  }

  it('fixe la limite à 15 jours après la dernière clôture', () => {
    assert.deepEqual(dateLimiteContestation(cloture), apres(15));
    assert.equal(dateLimiteContestation(null), null);
  });

  it('propose « Contester » au demandeur jusqu’à la limite incluse', () => {
    assert.equal(peutContester(termine, DEMANDEUR, apres(1)), true);
    assert.equal(peutContester(termine, DEMANDEUR, apres(15)), true);
    assert.equal(peutContester(termine, DEMANDEUR, apres(15, 1)), false);
  });

  it('accepte un demandeur renvoyé par populate ({ _id, nom… })', () => {
    const peuple = { ...termine, demandeur: { _id: DEMANDEUR.id, nom: 'Diallo' } };
    assert.equal(peutContester(peuple, DEMANDEUR, apres(1)), true);
  });

  it('ne propose pas « Contester » à un suiveur, au support ni hors du statut Terminé', () => {
    assert.equal(peutContester(termine, SUIVEUR, apres(1)), false);
    assert.equal(peutContester(termine, GESTIONNAIRE, apres(1)), false);
    assert.equal(peutContester({ ...termine, statut: 'EN_COURS' }, DEMANDEUR, apres(1)), false);
  });

  it('renvoie le motif nettoyé pour le demandeur dans le délai', () => {
    assert.equal(
      verifierReouverture(termine, { motif: `  ${MOTIF}  ` }, DEMANDEUR, apres(2)),
      MOTIF,
    );
  });

  it('laisse le support rouvrir après le délai, avec un motif', () => {
    assert.equal(verifierReouverture(termine, { motif: MOTIF }, GESTIONNAIRE, apres(40)), MOTIF);
  });

  it('refuse au demandeur une contestation après 15 jours (403)', () => {
    refuseReouverture(
      termine,
      { motif: MOTIF },
      DEMANDEUR,
      apres(16),
      403,
      /créez un nouveau ticket/,
    );
  });

  it('refuse à un suiveur de contester (403)', () => {
    refuseReouverture(termine, { motif: MOTIF }, SUIVEUR, apres(1), 403, /Seul le demandeur/);
  });

  it('exige un motif de 10 caractères au moins, espaces exclus', () => {
    for (const motif of [undefined, '', '   ', 'pas bon  ']) {
      refuseReouverture(termine, { motif }, DEMANDEUR, apres(1), 400, /10 caractères minimum/);
    }
    refuseReouverture(termine, { motif: 42 }, DEMANDEUR, apres(1), 400, /texte attendu/);
    refuseReouverture(termine, { motif: 'x'.repeat(501) }, GESTIONNAIRE, apres(1), 400, /500/);
  });

  it('refuse de rouvrir un ticket qui n’est pas terminé (409), même pour le support', () => {
    for (const statut of ['NOUVEAU', 'EN_COURS', 'ABANDONNE']) {
      refuseReouverture({ ...termine, statut }, { motif: MOTIF }, GESTIONNAIRE, apres(1), 409);
    }
  });
});

describe('Satisfaction : une semaine pour noter (VIGIE-25)', () => {
  const JOUR = 24 * 60 * 60 * 1000;
  const cloture = new Date('2026-11-14T09:30:00Z');
  const awa = { id: 'awa', role: 'CLIENT' };
  const ticket = { statut: 'TERMINE', demandeur: 'awa', dateCloture: cloture };

  it('limite = dernière clôture + 7 jours calendaires', () => {
    assert.equal(DELAI_SATISFACTION_JOURS, 7);
    assert.deepEqual(dateLimiteSatisfaction(cloture), new Date('2026-11-21T09:30:00Z'));
    assert.equal(dateLimiteSatisfaction(null), null);
    // Condition du filtre : une clôture plus récente que maintenant − 7 jours
    const maintenant = new Date('2026-11-20T00:00:00Z');
    assert.deepEqual(clotureMinPourNoter(maintenant), new Date(maintenant.getTime() - 7 * JOUR));
  });

  it('proposée au demandeur, sur un ticket terminé pas encore noté, dans la semaine', () => {
    const limite = new Date(cloture.getTime() + 7 * JOUR);
    assert.equal(peutNoter(ticket, awa, limite), true);
    assert.equal(peutNoter(ticket, awa, new Date(limite.getTime() + 1)), false);
    assert.equal(peutNoter({ ...ticket, satisfaction: 4 }, awa, limite), false);
    assert.equal(peutNoter({ ...ticket, statut: 'EN_COURS' }, awa, limite), false);
    assert.equal(peutNoter({ ...ticket, dateCloture: null }, awa, limite), false);
    assert.equal(peutNoter(ticket, { id: 'lea', role: 'CLIENT' }, limite), false);
    assert.equal(peutNoter(ticket, { id: 'awa', role: 'GESTIONNAIRE' }, limite), false);
  });

  it('note modifiable 10 minutes après la première, puis définitive', () => {
    assert.equal(DELAI_MODIFICATION_SATISFACTION_MINUTES, 10);
    const premiere = new Date('2026-11-19T10:00:00Z');
    const note = { ...ticket, satisfaction: 3, dateSatisfaction: premiere };
    const limite = new Date(premiere.getTime() + 10 * 60 * 1000);
    assert.equal(peutModifierNote(note, limite), true);
    assert.equal(peutModifierNote(note, new Date(limite.getTime() + 1)), false);
    // Pas encore noté, ou note sans heure : rien à modifier
    assert.equal(peutModifierNote(ticket, premiere), false);
    assert.equal(peutModifierNote({ ...ticket, satisfaction: 3 }, premiere), false);
    assert.deepEqual(premiereNoteMinPourModifier(limite), premiere);
  });

  it('après une réouverture puis une nouvelle clôture : nouvelle semaine', () => {
    // La réouverture efface la note (preparerReouverture) ; la clôture suivante repose dateCloture
    const nouvelleCloture = new Date(cloture.getTime() + 20 * JOUR);
    const reclos = { ...ticket, dateCloture: nouvelleCloture };
    assert.equal(peutNoter(reclos, awa, new Date(nouvelleCloture.getTime() + 3 * JOUR)), true);
  });
});
