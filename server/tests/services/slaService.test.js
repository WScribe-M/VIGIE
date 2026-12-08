import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const {
  alerteAEnvoyer,
  calculerEcheance,
  echeanceApresAttente,
  minutesOuvreesEntre,
  niveauAlerte,
  niveauSla,
} = await import('../../src/services/slaService.js');

// Horaires du cadrage (9.2) : du lundi au vendredi, de 9 h à 18 h (en minutes depuis minuit)
const HORAIRES = { jours: [1, 2, 3, 4, 5], debut: 9 * 60, fin: 18 * 60, seuilAlerte: 0.75 };

// Dates en heure locale. Le 20/11/2026 est un vendredi, le 23/11/2026 un lundi.
const le = (jour, heure, minute = 0) => new Date(2026, 10, jour, heure, minute);
const echeance = (debut, priorite) => calculerEcheance(debut, priorite, HORAIRES);

describe('calculerEcheance (SLA en heures ouvrées, cadrage 9.2)', () => {
  it('Critique (4 h) dans la journée', () => {
    assert.deepEqual(echeance(le(20, 10), 'CRITIQUE'), le(20, 14));
  });

  it('Critique ouvert le vendredi à 17 h : 1 h vendredi, 3 h lundi', () => {
    assert.deepEqual(echeance(le(20, 17), 'CRITIQUE'), le(23, 12));
  });

  it('Haute = un jour ouvré (9 h), pas 24 heures', () => {
    assert.deepEqual(echeance(le(20, 10), 'HAUTE'), le(23, 10));
  });

  it('Moyenne = 3 jours ouvrés', () => {
    assert.deepEqual(echeance(le(23, 9), 'MOYENNE'), le(25, 18));
  });

  it('Basse = 5 jours ouvrés', () => {
    assert.deepEqual(echeance(le(23, 9), 'BASSE'), le(27, 18));
  });

  it('un ticket ouvert le week-end démarre le lundi à 9 h', () => {
    assert.deepEqual(echeance(le(21, 15), 'CRITIQUE'), le(23, 13));
  });

  it('un ticket ouvert avant l’ouverture démarre à 9 h', () => {
    assert.deepEqual(echeance(le(23, 7), 'CRITIQUE'), le(23, 13));
  });

  it('un ticket ouvert après la fermeture démarre le lendemain à 9 h', () => {
    assert.deepEqual(echeance(le(23, 19, 30), 'CRITIQUE'), le(24, 13));
  });

  it('suit des horaires configurés autrement (samedi travaillé)', () => {
    const samedi = { ...HORAIRES, jours: [1, 2, 3, 4, 5, 6] };
    assert.deepEqual(calculerEcheance(le(21, 10), 'CRITIQUE', samedi), le(21, 14));
  });

  it('signale une configuration sans jour ouvré au lieu de boucler', () => {
    assert.throws(() => calculerEcheance(le(20, 10), 'CRITIQUE', { ...HORAIRES, jours: [] }));
  });
});

describe('minutesOuvreesEntre', () => {
  const minutes = (debut, fin) => minutesOuvreesEntre(debut, fin, HORAIRES);

  it('compte les minutes dans la journée', () => {
    assert.equal(minutes(le(20, 10), le(20, 14, 30)), 270);
  });

  it('ne compte ni la nuit, ni le week-end', () => {
    assert.equal(minutes(le(20, 17), le(23, 10)), 120); // vendredi 17 h → lundi 10 h
  });

  it('ignore les heures avant l’ouverture et après la fermeture', () => {
    assert.equal(minutes(le(23, 7), le(23, 20)), 540);
  });

  it('vaut 0 si la fin est avant le début', () => {
    assert.equal(minutes(le(23, 12), le(23, 10)), 0);
  });
});

describe('niveauSla (affichage, cadrage 9.2)', () => {
  const ticket = (champs) => ({ statut: 'EN_COURS', prioriteFinale: 'CRITIQUE', ...champs });
  const niveau = (champs, maintenant) => niveauSla(ticket(champs), maintenant, HORAIRES);

  it('dans les temps tant que moins de 75 % du délai est écoulé', () => {
    // Critique : 4 h ; à 10 h pour une échéance à 14 h, il reste 240 min
    assert.deepEqual(niveau({ echeanceSla: le(23, 14) }, le(23, 10)), {
      niveau: 'DANS_LES_TEMPS',
      minutes: 240,
    });
  });

  it('échéance proche à partir de 75 % du délai écoulé (reste 1 h sur 4 h)', () => {
    assert.deepEqual(niveau({ echeanceSla: le(23, 14) }, le(23, 13)), {
      niveau: 'ECHEANCE_PROCHE',
      minutes: 60,
    });
    assert.equal(niveau({ echeanceSla: le(23, 14) }, le(23, 12, 59)).niveau, 'DANS_LES_TEMPS');
  });

  it('en retard après l’échéance, retard compté en heures ouvrées', () => {
    // Échéance vendredi 17 h, lundi 10 h : 1 h vendredi + 1 h lundi
    assert.deepEqual(niveau({ echeanceSla: le(20, 17) }, le(23, 10)), {
      niveau: 'EN_RETARD',
      minutes: 120,
    });
  });

  it('suspendu en attente du demandeur, depuis le début de l’attente (calendaire)', () => {
    const attente = {
      statut: 'EN_ATTENTE_DEMANDEUR',
      dateStatut: le(20, 10),
      echeanceSla: le(20, 12),
    };
    assert.deepEqual(niveau(attente, le(21, 10)), { niveau: 'SUSPENDU', minutes: 24 * 60 });
  });

  it('rien pour un ticket clos', () => {
    assert.equal(niveau({ statut: 'TERMINE', echeanceSla: le(20, 12) }, le(23, 10)), null);
    assert.equal(niveau({ statut: 'ABANDONNE', echeanceSla: le(20, 12) }, le(23, 10)), null);
  });

  it('le seuil suit la priorité : Basse (5 jours) est « proche » à moins de 1,25 jour', () => {
    const basse = { prioriteFinale: 'BASSE', echeanceSla: le(27, 18) }; // vendredi 18 h
    assert.equal(niveau(basse, le(27, 9)).niveau, 'ECHEANCE_PROCHE'); // reste 9 h ≤ 11,25 h
    assert.equal(niveau(basse, le(26, 9)).niveau, 'DANS_LES_TEMPS'); // reste 18 h
  });
});

describe('alertes SLA : orange à 75 %, rouge à 100 % (VIGIE-20)', () => {
  // Critique ouvert le vendredi 20/11 à 10 h : échéance à 14 h (4 h ouvrées), orange à 13 h
  const ticket = (champs = {}) => ({
    statut: 'EN_COURS',
    prioriteFinale: 'CRITIQUE',
    echeanceSla: le(20, 14),
    niveauAlerteSla: 'AUCUNE',
    ...champs,
  });

  it('Critique 4 h : rien avant 3 h écoulées, orange à 3 h, rouge à 4 h', () => {
    assert.equal(niveauAlerte(ticket(), le(20, 12, 59), HORAIRES), 'AUCUNE');
    assert.equal(niveauAlerte(ticket(), le(20, 13), HORAIRES), 'ORANGE');
    assert.equal(niveauAlerte(ticket(), le(20, 13, 59), HORAIRES), 'ORANGE');
    assert.equal(niveauAlerte(ticket(), le(20, 14), HORAIRES), 'ROUGE');
  });

  it('les niveaux d’alerte suivent ceux du badge (Échéance proche, En retard)', () => {
    for (const [heure, minute] of [
      [12, 0],
      [13, 30],
      [15, 0],
    ]) {
      const maintenant = le(20, heure, minute);
      const badge = niveauSla(ticket(), maintenant, HORAIRES).niveau;
      const attendu = { DANS_LES_TEMPS: 'AUCUNE', ECHEANCE_PROCHE: 'ORANGE', EN_RETARD: 'ROUGE' };
      assert.equal(niveauAlerte(ticket(), maintenant, HORAIRES), attendu[badge]);
    }
  });

  it('compte en heures ouvrées : le week-end ne consomme pas le délai', () => {
    // Haute (1 jour = 9 h) ouverte le vendredi à 16 h : échéance le lundi à 16 h
    const haute = ticket({ prioriteFinale: 'HAUTE', echeanceSla: le(23, 16) });
    assert.equal(niveauAlerte(haute, le(21, 12), HORAIRES), 'AUCUNE');
    // orange à 75 % de 9 h = 6 h 45 : il reste 2 h 15 ouvrées, soit le lundi à 13 h 45
    assert.equal(niveauAlerte(haute, le(23, 13, 44), HORAIRES), 'AUCUNE');
    assert.equal(niveauAlerte(haute, le(23, 13, 45), HORAIRES), 'ORANGE');
  });

  it('n’alerte qu’au passage à un niveau plus élevé : pas de doublon', () => {
    assert.equal(alerteAEnvoyer(ticket(), le(20, 13, 30), HORAIRES), 'ORANGE');
    assert.equal(
      alerteAEnvoyer(ticket({ niveauAlerteSla: 'ORANGE' }), le(20, 13, 40), HORAIRES),
      null,
    );
    assert.equal(
      alerteAEnvoyer(ticket({ niveauAlerteSla: 'ORANGE' }), le(20, 14, 5), HORAIRES),
      'ROUGE',
    );
    assert.equal(alerteAEnvoyer(ticket({ niveauAlerteSla: 'ROUGE' }), le(20, 17), HORAIRES), null);
    // Une alerte rouge directement, si la tâche n'a pas tourné pendant la phase orange
    assert.equal(alerteAEnvoyer(ticket(), le(20, 15), HORAIRES), 'ROUGE');
  });

  it('n’alerte pas un ticket suspendu, clos ou sans échéance', () => {
    const tard = le(20, 17);
    assert.equal(alerteAEnvoyer(ticket({ statut: 'EN_ATTENTE_DEMANDEUR' }), tard, HORAIRES), null);
    assert.equal(alerteAEnvoyer(ticket({ statut: 'TERMINE' }), tard, HORAIRES), null);
    assert.equal(alerteAEnvoyer(ticket({ echeanceSla: null }), tard, HORAIRES), null);
  });
});

describe('echeanceApresAttente : le décompte reprend à la sortie de l’attente (VIGIE-20)', () => {
  const enAttente = (champs = {}) => ({
    statut: 'EN_ATTENTE_DEMANDEUR',
    prioriteFinale: 'CRITIQUE',
    dateStatut: le(20, 11),
    echeanceSla: le(20, 14),
    niveauAlerteSla: 'ORANGE',
    ...champs,
  });

  it('repousse l’échéance du temps passé en attente (2 h ouvrées)', () => {
    const maintenant = le(20, 13);
    assert.deepEqual(echeanceApresAttente(enAttente(), maintenant, HORAIRES), {
      echeanceSla: le(20, 16),
      niveauAlerteSla: 'AUCUNE',
    });
  });

  it('une attente sur le week-end ne compte que les heures ouvrées', () => {
    // Attente du vendredi 17 h au lundi 10 h : 1 h le vendredi + 1 h le lundi = 2 h
    const resultat = echeanceApresAttente(
      enAttente({ dateStatut: le(20, 17), echeanceSla: le(23, 12) }),
      le(23, 10),
      HORAIRES,
    );
    assert.deepEqual(resultat.echeanceSla, le(23, 14));
  });

  it('une attente d’une nuit ne compte pas les heures fermées', () => {
    // Attente du lundi 17 h au mardi 9 h 30 : 1 h + 30 min = 1 h 30, donc 17 h 30 devient mardi 10 h
    const resultat = echeanceApresAttente(
      enAttente({ dateStatut: le(23, 17), echeanceSla: le(23, 17, 30) }),
      new Date(2026, 10, 24, 9, 30),
      HORAIRES,
    );
    assert.deepEqual(resultat.echeanceSla, new Date(2026, 10, 24, 10, 0));
  });

  it('garde ROUGE si le ticket est encore en retard après l’attente : pas de seconde alerte', () => {
    // Échéance 10 h, dépassée ; en attente de 11 h à 11 h 10, repris à 11 h 10 : échéance 10 h 10
    const resultat = echeanceApresAttente(
      enAttente({ dateStatut: le(20, 11), echeanceSla: le(20, 10), niveauAlerteSla: 'ROUGE' }),
      le(20, 11, 10),
      HORAIRES,
    );
    assert.deepEqual(resultat.echeanceSla, le(20, 10, 10));
    assert.equal(resultat.niveauAlerteSla, 'ROUGE');
    const repris = { statut: 'EN_COURS', prioriteFinale: 'CRITIQUE', ...resultat };
    assert.equal(alerteAEnvoyer(repris, le(20, 11, 10), HORAIRES), null);
  });

  it('garde ORANGE si l’échéance repoussée est encore dans les 25 % restants', () => {
    // Échéance 14 h, orange depuis 13 h ; attente de 13 h 10 à 13 h 20 : échéance 14 h 10, reste 50 min
    const resultat = echeanceApresAttente(
      enAttente({ dateStatut: le(20, 13, 10), echeanceSla: le(20, 14), niveauAlerteSla: 'ORANGE' }),
      le(20, 13, 20),
      HORAIRES,
    );
    assert.equal(resultat.niveauAlerteSla, 'ORANGE');
  });

  it('redescend au niveau réel si le niveau enregistré est plus haut que celui de la nouvelle échéance', () => {
    // Niveau ROUGE enregistré alors que l'échéance (15 h) est loin : après 2 h d'attente, 17 h, 4 h restantes
    const resultat = echeanceApresAttente(
      enAttente({ dateStatut: le(20, 11), echeanceSla: le(20, 15), niveauAlerteSla: 'ROUGE' }),
      le(20, 13),
      HORAIRES,
    );
    assert.deepEqual(resultat.echeanceSla, le(20, 17));
    assert.equal(resultat.niveauAlerteSla, 'AUCUNE');
  });

  it('ne change rien hors de l’attente ou sans échéance', () => {
    assert.deepEqual(
      echeanceApresAttente(enAttente({ statut: 'EN_COURS' }), le(20, 13), HORAIRES),
      {},
    );
    assert.deepEqual(
      echeanceApresAttente(enAttente({ echeanceSla: null }), le(20, 13), HORAIRES),
      {},
    );
  });
});
