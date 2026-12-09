import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import mongoose from 'mongoose';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const {
  composerDescription,
  estimerTicket,
  filtreListe,
  lireParametresListe,
  preparerReouverture,
  preparerChangementStatut,
  preparerRequalification,
  preparerTicket,
  validerCreation,
} = await import('../../src/services/ticketService.js');
const { Ticket } = await import('../../src/models/index.js');
const { niveauSla } = await import('../../src/services/slaService.js');

const SERVICE = '665a1f0c2b7e4a0000000051';
const CLIENT = { id: '665a1f0c2b7e4a0000000001', role: 'CLIENT' };

function corpsValide(champs = {}) {
  return {
    titre: '  VPN coupé  ',
    description: { probleme: 'Le VPN refuse la connexion', depuis: 'Ce matin 8 h' },
    service: SERVICE,
    impact: 'FORT',
    urgence: 'HAUTE',
    ...champs,
  };
}

// Attend une erreur 400 de validation
function refuse(corps, message) {
  assert.throws(
    () => validerCreation(corps),
    (err) => {
      assert.equal(err.status, 400);
      if (message) assert.match(err.message, message);
      return true;
    },
  );
}

describe('composerDescription (description guidée, cadrage 9.9)', () => {
  it('assemble les trois rubriques, toujours dans le même ordre', () => {
    const texte = composerDescription({
      messageErreur: 'Erreur 809',
      depuis: 'Ce matin',
      probleme: 'Le VPN refuse la connexion',
    });
    assert.equal(
      texte,
      "Que se passe-t-il ?\nLe VPN refuse la connexion\n\nDepuis quand ?\nCe matin\n\nQuel message d'erreur ?\nErreur 809",
    );
  });

  it('garde la rubrique facultative, avec « Non précisé »', () => {
    const texte = composerDescription({ probleme: 'Imprimante muette', depuis: 'Hier' });
    assert.match(texte, /Quel message d'erreur \?\nNon précisé$/);
  });

  it('exige « Que se passe-t-il ? » et « Depuis quand ? »', () => {
    assert.throws(() => composerDescription({ probleme: 'X' }), { status: 400 });
    assert.throws(() => composerDescription({ depuis: 'Hier', probleme: '   ' }), { status: 400 });
  });

  it('refuse une description en texte libre', () => {
    assert.throws(() => composerDescription('VPN coupé depuis ce matin'), { status: 400 });
  });
});

describe('validerCreation', () => {
  it('accepte un ticket complet et nettoie les espaces', () => {
    const champs = validerCreation(corpsValide());
    assert.equal(champs.titre, 'VPN coupé');
    assert.match(champs.description, /^Que se passe-t-il \?\nLe VPN refuse la connexion/);
  });

  it('refuse une priorité, un délai, un statut ou un demandeur envoyés par le client', () => {
    refuse(corpsValide({ priorite: 'CRITIQUE' }), /priorite/);
    refuse(corpsValide({ echeanceSla: '2026-11-20' }), /echeanceSla/);
    refuse(corpsValide({ statut: 'TERMINE' }), /statut/);
    refuse(corpsValide({ demandeur: CLIENT.id }), /demandeur/);
  });

  it('exige un titre de 120 caractères au plus', () => {
    refuse(corpsValide({ titre: '' }), /Titre/);
    refuse(corpsValide({ titre: 'x'.repeat(121) }), /120/);
    assert.equal(validerCreation(corpsValide({ titre: 'x'.repeat(120) })).titre.length, 120);
  });

  it('refuse un impact, une urgence ou un service invalides', () => {
    refuse(corpsValide({ impact: 'ENORME' }), /Impact/);
    refuse(corpsValide({ urgence: undefined }), /Urgence/);
    refuse(corpsValide({ service: 'vpn' }), /Service/);
    refuse(corpsValide({ service: { $ne: null } }), /Service/);
  });

  it('refuse un corps absent ou qui n’est pas un objet', () => {
    refuse(undefined);
    refuse([]);
  });
});

describe('preparerTicket', () => {
  const maintenant = new Date(2026, 10, 20, 10, 0); // vendredi 10 h
  const preparer = (champs = {}) =>
    preparerTicket({ ...validerCreation(corpsValide()), ...champs }, CLIENT, {
      numero: 42,
      domaine: 'RESEAU',
      maintenant,
    });

  it('crée un ticket NOUVEAU dont le demandeur est l’utilisateur connecté', () => {
    const ticket = preparer();
    assert.equal(ticket.statut, 'NOUVEAU');
    assert.equal(ticket.demandeur, CLIENT.id);
    assert.equal(ticket.createur, CLIENT.id);
    assert.equal(ticket.canal, 'APPLICATION');
    assert.equal(ticket.numero, 42);
    assert.deepEqual(ticket.dateStatut, maintenant);
  });

  it('calcule la priorité et l’échéance SLA à partir de l’impact et de l’urgence', () => {
    const ticket = preparer(); // FORT × HAUTE
    assert.equal(ticket.prioriteCalculee, 'CRITIQUE');
    assert.equal(ticket.prioriteFinale, 'CRITIQUE');
    assert.deepEqual(ticket.echeanceSla, new Date(2026, 10, 20, 14, 0)); // + 4 h ouvrées
  });

  it('trace la création dans l’historique', () => {
    assert.deepEqual(preparer().historique, [
      { auteur: CLIENT.id, champ: 'statut', ancienneValeur: null, nouvelleValeur: 'NOUVEAU' },
    ]);
  });

  it('produit un document que le schéma Ticket accepte', async () => {
    const ticket = new Ticket(preparer());
    await ticket.validate();
    assert.equal(ticket.rangPriorite, 4);
    assert.ok(mongoose.isValidObjectId(ticket.service));
  });
});

describe('estimerTicket', () => {
  it('donne la même priorité et la même échéance qu’à la création', () => {
    const maintenant = new Date(2026, 10, 20, 10, 0);
    const estimation = estimerTicket('FORT', 'HAUTE', maintenant);
    const ticket = preparerTicket(validerCreation(corpsValide()), CLIENT, {
      numero: 1,
      domaine: 'RESEAU',
      maintenant,
    });
    assert.equal(estimation.prioriteCalculee, ticket.prioriteFinale);
    assert.deepEqual(estimation.echeanceSla, ticket.echeanceSla);
  });

  it('refuse un impact ou une urgence invalides', () => {
    assert.throws(() => estimerTicket('ENORME', 'HAUTE'), { status: 400 });
    assert.throws(() => estimerTicket('FORT', undefined), { status: 400 });
  });
});

describe('preparerRequalification (VIGIE-5)', () => {
  const GESTIONNAIRE = { id: '665a1f0c2b7e4a0000000002', role: 'GESTIONNAIRE' };
  const MOTIF = 'Toute la comptabilité est bloquée';
  const maintenant = new Date(2026, 10, 20, 16, 0); // vendredi 16 h
  const actuel = { statut: 'EN_COURS', prioriteFinale: 'MOYENNE' };
  const preparer = (ticket = actuel, donnees = { priorite: 'CRITIQUE', motif: MOTIF }) =>
    preparerRequalification(ticket, donnees, GESTIONNAIRE, maintenant);

  it('met à jour la priorité finale et son rang ensemble', () => {
    const { $set } = preparer().miseAJour;
    assert.equal($set.prioriteFinale, 'CRITIQUE');
    assert.equal($set.rangPriorite, 4);
    // La priorité calculée par la matrice reste celle de la création
    assert.equal('prioriteCalculee' in $set, false);
  });

  it('recalcule l’échéance à partir de la requalification (décision du 20/11)', () => {
    const { $set } = preparer().miseAJour;
    // Critique = 4 h ouvrées : 2 h vendredi (16 h → 18 h), puis 2 h lundi (9 h → 11 h)
    assert.deepEqual($set.echeanceSla, new Date(2026, 10, 23, 11, 0));
    assert.equal($set.niveauAlerteSla, 'AUCUNE');
  });

  it('trace l’ancienne et la nouvelle valeur, l’auteur, la date et le motif', () => {
    assert.deepEqual(preparer().miseAJour.$push.historique, {
      auteur: GESTIONNAIRE.id,
      champ: 'priorite',
      ancienneValeur: 'MOYENNE',
      nouvelleValeur: 'CRITIQUE',
      motif: MOTIF,
      date: maintenant,
    });
  });

  it('n’écrit que si la priorité lue est toujours là et le ticket pas clos (sinon 409)', () => {
    assert.deepEqual(preparer().filtre, {
      prioriteFinale: 'MOYENNE',
      statut: { $nin: ['TERMINE', 'ABANDONNE'] },
    });
  });

  it('refuse un ticket Terminé ou Abandonné (409)', () => {
    for (const statut of ['TERMINE', 'ABANDONNE']) {
      assert.throws(() => preparer({ ...actuel, statut }), { status: 409 });
    }
  });

  it('accepte un ticket Nouveau ou En attente du demandeur', () => {
    for (const statut of ['NOUVEAU', 'EN_ATTENTE_DEMANDEUR']) {
      assert.ok(preparer({ ...actuel, statut }));
    }
  });

  it('refuse un motif trop court (400)', () => {
    assert.throws(() => preparer(actuel, { priorite: 'CRITIQUE', motif: 'urgent' }), {
      status: 400,
      message: 'Indiquez un motif (10 caractères minimum).',
    });
  });
});

describe('lireParametresListe : filtres, recherche, tri et pagination (VIGIE-6)', () => {
  const TECHNICIEN = '665a1f0c2b7e4a0000000002';
  const refuseListe = (parametres, message) =>
    assert.throws(
      () => lireParametresListe(parametres),
      (err) => {
        assert.equal(err.status, 400);
        assert.match(err.message, message);
        return true;
      },
    );

  it("sans paramètre : les plus récents d'abord, 10 par page", () => {
    const liste = lireParametresListe({});
    assert.deepEqual(liste.criteres, []);
    assert.deepEqual(liste.tri, { createdAt: -1, numero: -1 });
    assert.equal(liste.page, 1);
    assert.equal(liste.parPage, 10);
  });

  it('combine les filtres statut, priorité, domaine et technicien (listes séparées par des virgules)', () => {
    const { criteres } = lireParametresListe({
      statut: 'NOUVEAU,EN_COURS',
      priorite: ['HAUTE', 'CRITIQUE'],
      domaine: 'RESEAU',
      technicien: TECHNICIEN,
    });
    assert.deepEqual(criteres, [
      { statut: { $in: ['NOUVEAU', 'EN_COURS'] } },
      { prioriteFinale: { $in: ['HAUTE', 'CRITIQUE'] } },
      { domaine: { $in: ['RESEAU'] } },
      { technicien: { $in: [TECHNICIEN] } },
    ]);
  });

  it('refuse une valeur hors liste, un identifiant invalide ou un objet (injection $ne)', () => {
    refuseListe({ statut: 'FERME' }, /Statut invalide/);
    refuseListe({ priorite: 'URGENTE' }, /Priorité invalide/);
    refuseListe({ domaine: 'COMPTA' }, /Domaine invalide/);
    refuseListe({ technicien: 'pas-un-id' }, /Technicien invalide/);
    refuseListe({ service: 'x' }, /Service invalide/);
    refuseListe({ statut: { $ne: 'NOUVEAU' } }, /Statut/);
    refuseListe({ q: { $ne: '' } }, /Recherche invalide/);
  });

  it('cherche par numéro (VIG-0042, vig42, 42), par titre et par service', () => {
    const service = '665a1f0c2b7e4a0000000051';
    for (const q of ['VIG-0042', 'vig42', '42']) {
      const { criteres } = lireParametresListe({ q }, [service]);
      assert.deepEqual(criteres[0].$or[2], { numero: 42 });
    }
    const { criteres } = lireParametresListe({ q: 'vpn' }, [service]);
    const [titre, parService] = criteres[0].$or;
    assert.ok(titre.titre.test('Le VPN est coupé'));
    assert.deepEqual(parService, { service: { $in: [service] } });
    assert.equal(criteres[0].$or.length, 2);
  });

  it("lit le texte cherché tel quel : « C++ » n'est pas une expression", () => {
    const { criteres } = lireParametresListe({ q: 'C++ (beta' });
    assert.ok(criteres[0].$or[0].titre.test('Erreur C++ (beta)'));
  });

  it("trie la priorité sur rangPriorite, départagée par l'échéance", () => {
    assert.deepEqual(lireParametresListe({ tri: 'priorite' }).tri, {
      rangPriorite: -1,
      echeanceSla: 1,
      numero: -1,
    });
  });

  it('trie par échéance et par statut, dans le sens demandé', () => {
    // Le groupe (en délai, en attente, clos) passe avant l'échéance, toujours dans le même ordre
    assert.deepEqual(lireParametresListe({ tri: 'echeance' }).tri, {
      etapeEcheance: 1,
      echeanceSla: 1,
      numero: 1,
    });
    assert.deepEqual(lireParametresListe({ tri: 'echeance', ordre: 'desc' }).tri, {
      etapeEcheance: 1,
      echeanceSla: -1,
      numero: -1,
    });
    assert.deepEqual(Object.keys(lireParametresListe({ tri: 'echeance' }).tri)[0], 'etapeEcheance');
    assert.deepEqual(lireParametresListe({ tri: 'statut' }).tri, { statut: 1, numero: 1 });
    refuseListe({ tri: 'prioriteFinale' }, /Tri invalide/);
    refuseListe({ tri: 'toString' }, /Tri invalide/);
    refuseListe({ ordre: 'haut' }, /Ordre invalide/);
  });

  it('pagine côté serveur, 50 par page au plus', () => {
    const liste = lireParametresListe({ page: '3', parPage: '20' });
    assert.equal(liste.page, 3);
    assert.equal(liste.parPage, 20);
    assert.equal(lireParametresListe({ parPage: '500' }).parPage, 50);
    refuseListe({ page: '0' }, /Page invalide/);
    refuseListe({ page: 'abc' }, /Page invalide/);
    refuseListe({ parPage: '-5' }, /Taille de page invalide/);
  });
});

describe('preparerReouverture (VIGIE-30)', () => {
  const DEMANDEUR = { id: '665a1f0c2b7e4a0000000001', role: 'CLIENT' };
  const GESTIONNAIRE = { id: '665a1f0c2b7e4a0000000002', role: 'GESTIONNAIRE' };
  const MOTIF = 'L’envoi échoue toujours vers l’extérieur.';
  const cloture = new Date(2026, 10, 18, 9, 30);
  const maintenant = new Date(2026, 10, 20, 16, 0); // vendredi 16 h
  const actuel = {
    statut: 'TERMINE',
    demandeur: DEMANDEUR.id,
    technicien: GESTIONNAIRE.id,
    prioriteFinale: 'CRITIQUE',
    dateCloture: cloture,
  };
  const preparer = (utilisateur = DEMANDEUR) =>
    preparerReouverture(actuel, { motif: MOTIF }, utilisateur, maintenant);

  it('repasse le ticket En cours sans changer de technicien', () => {
    const { $set } = preparer().miseAJour;
    assert.equal($set.statut, 'EN_COURS');
    assert.deepEqual($set.dateStatut, maintenant);
    assert.equal('technicien' in $set, false);
    assert.equal('datePriseEnCharge' in $set, false);
  });

  it('remet dateCloture à null et compte une réouverture de plus', () => {
    const { $set, $inc } = preparer().miseAJour;
    assert.equal($set.dateCloture, null);
    assert.deepEqual($inc, { nbReouvertures: 1 });
  });

  it('recalcule l’échéance à partir de la réouverture', () => {
    const { $set } = preparer().miseAJour;
    // Critique = 4 h ouvrées : 2 h vendredi (16 h → 18 h), puis 2 h lundi (9 h → 11 h)
    assert.deepEqual($set.echeanceSla, new Date(2026, 10, 23, 11, 0));
    assert.equal($set.niveauAlerteSla, 'AUCUNE');
  });

  it('trace Terminé → En cours avec le motif et son auteur', () => {
    const { historique } = preparer().miseAJour.$push;
    assert.equal(historique.champ, 'statut');
    assert.equal(historique.ancienneValeur, 'TERMINE');
    assert.equal(historique.nouvelleValeur, 'EN_COURS');
    assert.equal(historique.motif, MOTIF);
    assert.equal(historique.auteur, DEMANDEUR.id);
  });

  it('ajoute le motif d’une contestation aux échanges', () => {
    const { contestation, miseAJour } = preparer();
    assert.equal(contestation, true);
    assert.deepEqual(miseAJour.$push.commentaires, {
      auteur: DEMANDEUR.id,
      texte: MOTIF,
      date: maintenant,
    });
  });

  it('n’ajoute pas de commentaire pour une réouverture par le support', () => {
    const { contestation, miseAJour } = preparer(GESTIONNAIRE);
    assert.equal(contestation, false);
    assert.equal('commentaires' in miseAJour.$push, false);
  });

  it('écrit seulement si le ticket est encore terminé depuis la même clôture', () => {
    assert.deepEqual(preparer().filtre, { statut: 'TERMINE', dateCloture: cloture });
  });
});

describe('reprise après attente et requalification (VIGIE-20)', () => {
  const GESTIONNAIRE = { id: '665a1f0c2b7e4a0000000002', role: 'GESTIONNAIRE' };
  // Dates en heure locale : le 23/11/2026 est un lundi
  const le = (heure, minute = 0) => new Date(2026, 10, 23, heure, minute);

  const requalifier = (actuel, maintenant) =>
    preparerRequalification(
      { prioriteFinale: 'BASSE', ...actuel },
      { priorite: 'CRITIQUE', motif: 'Deux sites touchés, le CRM est inaccessible.' },
      GESTIONNAIRE,
      maintenant,
    );

  it('une requalification pendant l’attente ne touche pas à dateStatut (badge « Suspendu depuis », tri de l’onglet)', () => {
    const { miseAJour } = requalifier(
      { statut: 'EN_ATTENTE_DEMANDEUR', dateStatut: le(9) },
      le(12),
    );
    assert.equal('dateStatut' in miseAJour.$set, false);
  });

  it('en attente depuis 9 h, requalifié à 12 h : « depuis 3 h » reste affiché, pas « depuis 5 min »', () => {
    const { miseAJour } = requalifier(
      { statut: 'EN_ATTENTE_DEMANDEUR', dateStatut: le(9) },
      le(12),
    );
    const ticket = { statut: 'EN_ATTENTE_DEMANDEUR', dateStatut: le(9), ...miseAJour.$set };
    assert.deepEqual(niveauSla(ticket, le(12, 5)), { niveau: 'SUSPENDU', minutes: 185 });
  });

  it('en attente, le délai complet part de l’entrée en attente ; le filtre attend cette même entrée', () => {
    const { filtre, miseAJour } = requalifier(
      { statut: 'EN_ATTENTE_DEMANDEUR', dateStatut: le(9) },
      le(12),
    );
    // Critique : 4 h ouvrées depuis 9 h
    assert.deepEqual(miseAJour.$set.echeanceSla, le(13));
    assert.deepEqual(filtre.dateStatut, le(9));
  });

  it('hors de l’attente, le délai complet part de la requalification', () => {
    const { filtre, miseAJour } = requalifier({ statut: 'EN_COURS', dateStatut: le(9) }, le(12));
    assert.deepEqual(miseAJour.$set.echeanceSla, le(16));
    assert.equal('dateStatut' in filtre, false);
    assert.equal('dateStatut' in miseAJour.$set, false);
  });

  it('requalifié à 12 h pendant une attente commencée à 9 h, repris à 13 h : échéance 17 h, pas mardi', () => {
    const { miseAJour: requalification } = requalifier(
      { statut: 'EN_ATTENTE_DEMANDEUR', dateStatut: le(9) },
      le(12),
    );
    const { $set } = requalification;
    const ticket = {
      statut: 'EN_ATTENTE_DEMANDEUR',
      prioriteFinale: 'CRITIQUE',
      dateStatut: le(9),
      echeanceSla: $set.echeanceSla,
      niveauAlerteSla: $set.niveauAlerteSla,
    };
    const { miseAJour } = preparerChangementStatut(
      ticket,
      { statut: 'EN_COURS' },
      GESTIONNAIRE,
      le(13),
    );
    assert.deepEqual(miseAJour.$set.echeanceSla, le(17));
  });

  it('la reprise repousse l’échéance et la met dans l’état attendu (une requalification parallèle donne 409)', () => {
    const actuel = {
      statut: 'EN_ATTENTE_DEMANDEUR',
      prioriteFinale: 'CRITIQUE',
      dateStatut: le(10),
      echeanceSla: le(14),
      niveauAlerteSla: 'AUCUNE',
    };
    const { filtre, miseAJour } = preparerChangementStatut(
      actuel,
      { statut: 'EN_COURS' },
      GESTIONNAIRE,
      le(12),
    );
    assert.deepEqual(miseAJour.$set.echeanceSla, le(16));
    assert.deepEqual(filtre, { statut: 'EN_ATTENTE_DEMANDEUR', echeanceSla: le(14) });
  });

  it('sans reprise (passage en Abandonné), l’échéance n’est ni modifiée ni dans le filtre', () => {
    const { filtre, miseAJour } = preparerChangementStatut(
      {
        statut: 'EN_ATTENTE_DEMANDEUR',
        prioriteFinale: 'HAUTE',
        dateStatut: le(10),
        echeanceSla: le(14),
      },
      { statut: 'ABANDONNE', motif: 'Le demandeur ne répond plus depuis une semaine.' },
      GESTIONNAIRE,
      le(12),
    );
    assert.equal('echeanceSla' in miseAJour.$set, false);
    assert.deepEqual(filtre, { statut: 'EN_ATTENTE_DEMANDEUR' });
  });
});

describe('filtreListe (VIGIE-6, visibilité de la liste)', () => {
  const client = { id: '665f00000000000000000001', role: 'CLIENT' };
  const recherche = { $or: [{ titre: /vpn/i }, { numero: 42 }] };

  it("garde la visibilité d'un CLIENT à côté de sa recherche, sans que l'une écrase l'autre", () => {
    const { $and } = filtreListe(client, [recherche]);
    assert.equal($and.length, 2);
    assert.deepEqual($and[0].$or, [
      { demandeur: client.id },
      { suiveurs: client.id },
      { enCopie: client.id },
    ]);
    assert.deepEqual($and[1], recherche);
  });

  it('garde la visibilité même sans aucun critère', () => {
    assert.deepEqual(filtreListe(client, []).$and[0].$or[0], { demandeur: client.id });
  });

  it('ne restreint pas le support ni le LECTEUR', () => {
    for (const role of ['GESTIONNAIRE', 'ADMIN', 'LECTEUR']) {
      assert.deepEqual(filtreListe({ id: client.id, role }, [recherche]).$and, [{}, recherche]);
    }
  });
});

describe('création pour un tiers (VIGIE-10)', () => {
  const DEMANDEUR = '665a1f0c2b7e4a0000000077';
  const GESTIONNAIRE = { id: '665a1f0c2b7e4a0000000002', role: 'GESTIONNAIRE' };
  const pourTiers = (champs = {}) =>
    corpsValide({ demandeur: DEMANDEUR, canal: 'TELEPHONE', ...champs });
  const refuseSupport = (corps, message, role = 'GESTIONNAIRE') =>
    assert.throws(
      () => validerCreation(corps, role),
      (err) => {
        assert.equal(err.status, 400);
        assert.match(err.message, message);
        return true;
      },
    );

  it('le support fournit le demandeur et le canal d’origine', () => {
    for (const role of ['GESTIONNAIRE', 'ADMIN']) {
      const champs = validerCreation(pourTiers(), role);
      assert.equal(champs.demandeur, DEMANDEUR);
      assert.equal(champs.canal, 'TELEPHONE');
    }
    for (const canal of ['TELEPHONE', 'EMAIL', 'DIRECT']) {
      assert.equal(validerCreation(pourTiers({ canal }), 'GESTIONNAIRE').canal, canal);
    }
  });

  it('le support doit choisir un demandeur valide et un canal parmi les trois', () => {
    refuseSupport(corpsValide({ canal: 'EMAIL' }), /Demandeur invalide/);
    refuseSupport(pourTiers({ demandeur: 'pas-un-id' }), /Demandeur invalide/);
    refuseSupport(pourTiers({ demandeur: { $ne: null } }), /Demandeur invalide/);
    refuseSupport(corpsValide({ demandeur: DEMANDEUR }), /Canal d’origine invalide/);
    refuseSupport(pourTiers({ canal: 'FAX' }), /Canal d’origine invalide/);
  });

  it('APPLICATION n’est pas un canal à choisir : c’est celui du demandeur qui crée lui-même', () => {
    refuseSupport(pourTiers({ canal: 'APPLICATION' }), /Canal d’origine invalide/);
  });

  it('un CLIENT ne choisit ni le demandeur ni le canal (le demandeur est dans le jeton)', () => {
    refuse(pourTiers(), /Champ non autorisé : demandeur, canal/);
    refuse(corpsValide({ canal: 'TELEPHONE' }), /Champ non autorisé : canal/);
    assert.equal('demandeur' in validerCreation(corpsValide()), false);
  });

  it('le tiers devient le demandeur, le support reste le créateur, le canal est celui choisi', () => {
    const champs = validerCreation(pourTiers({ canal: 'DIRECT' }), 'GESTIONNAIRE');
    const ticket = preparerTicket(champs, GESTIONNAIRE, {
      numero: 7,
      domaine: 'RESEAU',
      maintenant: new Date(2026, 10, 24, 10, 0),
    });
    assert.equal(ticket.demandeur, DEMANDEUR);
    assert.equal(ticket.createur, GESTIONNAIRE.id);
    assert.equal(ticket.canal, 'DIRECT');
    // Le support est aussi l'auteur de la première entrée de l'historique
    assert.equal(ticket.historique[0].auteur, GESTIONNAIRE.id);
  });

  it('un ticket créé par le client lui-même : il est demandeur et créateur, canal APPLICATION', () => {
    const ticket = preparerTicket(validerCreation(corpsValide()), CLIENT, {
      numero: 8,
      domaine: 'RESEAU',
      maintenant: new Date(2026, 10, 24, 10, 0),
    });
    assert.equal(ticket.demandeur, CLIENT.id);
    assert.equal(ticket.createur, CLIENT.id);
    assert.equal(ticket.canal, 'APPLICATION');
  });
});
