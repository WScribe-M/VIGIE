import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const {
  COMMENTAIRE_MAX,
  ajouterCommentaire,
  attribuerTechnicien,
  noterSatisfaction,
  preparerAttribution,
  roomsDuCommentaire,
  verifierCommentaire,
  verifierNoteInterne,
  verifierSatisfaction,
} = await import('../../src/services/ticketInteractionService.js');
const { Ticket, User } = await import('../../src/models/index.js');

// Assignation et commentaires (VIGIE-29), sans base de données : les requêtes Mongoose sont simulées

const TICKET_ID = '665a1f0c2b7e4a00000000a1';
const SOPHIE = '665a1f0c2b7e4a0000000011';
const MAMADOU = '665a1f0c2b7e4a0000000012';
const GESTIONNAIRE = { id: '665a1f0c2b7e4a0000000013', role: 'GESTIONNAIRE' };
const CLIENT = { id: '665a1f0c2b7e4a0000000001', role: 'CLIENT' };
const MAINTENANT = new Date('2026-11-20T10:00:00Z');

// Requête Mongoose chaînable (select, populate, sort, lean) qui renvoie `resultat`
function requete(resultat) {
  const chaine = {
    select: () => chaine,
    populate: () => chaine,
    sort: () => chaine,
    lean: async () => resultat,
  };
  return chaine;
}

// Ticket tel que le relit lireTicket après l'écriture
function ticketLu(champs = {}) {
  return {
    _id: TICKET_ID,
    numero: 27,
    titre: 'Coupure VPN',
    statut: 'EN_COURS',
    demandeur: { _id: CLIENT.id, prenom: 'Awa', nom: 'Diallo' },
    vuParSupportLe: MAINTENANT,
    suiveurs: [],
    enCopie: [],
    historique: [],
    commentaires: [],
    ...champs,
  };
}

afterEach(() => mock.restoreAll());

describe('preparerAttribution', () => {
  it('ticket NOUVEAU : passe En cours, avec le statut puis le technicien dans l’historique', () => {
    const { filtre, miseAJour } = preparerAttribution(
      {
        _id: TICKET_ID,
        statut: 'NOUVEAU',
        technicien: null,
        // Créé 30 minutes plus tôt, un vendredi en heures ouvrées
        createdAt: new Date(MAINTENANT.getTime() - 30 * 60 * 1000),
      },
      SOPHIE,
      GESTIONNAIRE,
      MAINTENANT,
    );
    // État attendu dans le filtre : rien n'est écrit si un collègue a agi entre-temps
    assert.deepEqual(filtre, { _id: TICKET_ID, statut: 'NOUVEAU', technicien: null });
    assert.deepEqual(miseAJour.$set, {
      technicien: SOPHIE,
      statut: 'EN_COURS',
      dateStatut: MAINTENANT,
      datePriseEnCharge: MAINTENANT,
      // Délai de prise en charge en minutes ouvrées (VIGIE-24)
      minutesPriseEnCharge: 30,
    });
    const entrees = miseAJour.$push.historique.$each;
    assert.deepEqual(
      entrees.map((e) => [e.champ, e.ancienneValeur, e.nouvelleValeur]),
      [
        ['statut', 'NOUVEAU', 'EN_COURS'],
        ['technicien', null, SOPHIE],
      ],
    );
    assert.ok(entrees.every((e) => e.auteur === GESTIONNAIRE.id && e.motif === undefined));
  });

  it('ticket En cours : change seulement le technicien, l’ancien est gardé dans l’historique', () => {
    const { filtre, miseAJour } = preparerAttribution(
      { _id: TICKET_ID, statut: 'EN_COURS', technicien: MAMADOU },
      SOPHIE,
      GESTIONNAIRE,
      MAINTENANT,
    );
    assert.equal(filtre.technicien, MAMADOU);
    assert.deepEqual(miseAJour.$set, { technicien: SOPHIE });
    const [entree] = miseAJour.$push.historique.$each;
    assert.equal(entree.ancienneValeur, MAMADOU);
    assert.equal(entree.nouvelleValeur, SOPHIE);
  });

  it('refuse un ticket clos (409) et le technicien déjà affecté (400)', () => {
    for (const statut of ['TERMINE', 'ABANDONNE']) {
      assert.throws(() => preparerAttribution({ statut }, SOPHIE, GESTIONNAIRE, MAINTENANT), {
        status: 409,
      });
    }
    assert.throws(
      () =>
        preparerAttribution(
          { statut: 'EN_COURS', technicien: SOPHIE },
          SOPHIE,
          GESTIONNAIRE,
          MAINTENANT,
        ),
      { status: 400 },
    );
  });
});

describe('attribuerTechnicien', () => {
  it('réservée au support : 403 pour un client ou un lecteur', async () => {
    for (const role of ['CLIENT', 'LECTEUR']) {
      await assert.rejects(attribuerTechnicien(TICKET_ID, SOPHIE, { id: 'x', role }), {
        status: 403,
      });
    }
  });

  it('le responsable DSI (GESTIONNAIRE) peut attribuer : cadrage §2', async () => {
    mock.method(User, 'findOne', () => requete({ _id: SOPHIE }));
    mock.method(Ticket, 'findById', () =>
      requete(ticketLu({ statut: 'NOUVEAU', technicien: null })),
    );
    const ecriture = mock.method(Ticket, 'findOneAndUpdate', () =>
      requete({ _id: TICKET_ID, statut: 'EN_COURS' }),
    );
    // Fiche relue pour le support : doublons rattachés (VIGIE-16), aucun ici
    mock.method(Ticket, 'find', () => requete([]));
    const ticket = await attribuerTechnicien(TICKET_ID, SOPHIE, GESTIONNAIRE, MAINTENANT);
    assert.equal(ecriture.mock.callCount(), 1);
    assert.equal(ticket.reference, 'VIG-0027');
  });

  it('ticket NOUVEAU attribué : la file change, ses personnes sont prévenues (VIGIE-41)', async () => {
    for (const [statut, fileModifiee] of [
      ['NOUVEAU', true],
      ['EN_COURS', false],
    ]) {
      mock.method(User, 'findOne', () => requete({ _id: SOPHIE }));
      mock.method(Ticket, 'findById', () => requete(ticketLu({ statut, technicien: null })));
      mock.method(Ticket, 'findOneAndUpdate', () =>
        requete({ _id: TICKET_ID, statut: 'EN_COURS' }),
      );
      const find = mock.method(Ticket, 'find', () => requete([]));
      await attribuerTechnicien(TICKET_ID, SOPHIE, GESTIONNAIRE, MAINTENANT);
      // signalerFileModifiee cherche les tickets NOUVEAU pour trouver qui prévenir
      const fileLue = find.mock.calls.some(
        ({ arguments: [filtre] }) => filtre?.statut === 'NOUVEAU',
      );
      assert.equal(fileLue, fileModifiee, statut);
      mock.restoreAll();
    }
  });

  it('technicien invalide, inactif ou non gestionnaire : 400', async () => {
    await assert.rejects(attribuerTechnicien(TICKET_ID, 'abc', GESTIONNAIRE), { status: 400 });
    // findOne filtre sur role GESTIONNAIRE et actif : personne trouvé
    const recherche = mock.method(User, 'findOne', () => requete(null));
    await assert.rejects(attribuerTechnicien(TICKET_ID, SOPHIE, GESTIONNAIRE), { status: 400 });
    assert.deepEqual(recherche.mock.calls[0].arguments[0], {
      _id: SOPHIE,
      role: 'GESTIONNAIRE',
      actif: true,
    });
  });

  it('ticket introuvable : 404', async () => {
    await assert.rejects(attribuerTechnicien('abc', SOPHIE, GESTIONNAIRE), { status: 404 });
    mock.method(User, 'findOne', () => requete({ _id: SOPHIE }));
    mock.method(Ticket, 'findById', () => requete(null));
    await assert.rejects(attribuerTechnicien(TICKET_ID, SOPHIE, GESTIONNAIRE), { status: 404 });
  });

  it('un collègue a agi entre la lecture et l’écriture : 409', async () => {
    mock.method(User, 'findOne', () => requete({ _id: SOPHIE }));
    mock.method(Ticket, 'findById', () =>
      requete(ticketLu({ statut: 'NOUVEAU', technicien: null })),
    );
    mock.method(Ticket, 'findOneAndUpdate', () => requete(null));
    await assert.rejects(attribuerTechnicien(TICKET_ID, SOPHIE, GESTIONNAIRE), { status: 409 });
  });
});

describe('verifierCommentaire', () => {
  it('nettoie le texte', () => {
    assert.equal(verifierCommentaire({ texte: '  Le VPN remarche  ' }), 'Le VPN remarche');
  });

  it('refuse un commentaire vide, absent ou trop long (400)', () => {
    for (const donnees of [undefined, {}, { texte: '   ' }, { texte: 42 }]) {
      assert.throws(() => verifierCommentaire(donnees), { status: 400 });
    }
    assert.throws(() => verifierCommentaire({ texte: 'a'.repeat(COMMENTAIRE_MAX + 1) }), {
      status: 400,
    });
    assert.equal(
      verifierCommentaire({ texte: 'a'.repeat(COMMENTAIRE_MAX) }).length,
      COMMENTAIRE_MAX,
    );
  });
});

describe('ajouterCommentaire', () => {
  it('le lecteur est en lecture seule : 403', async () => {
    await assert.rejects(
      ajouterCommentaire(TICKET_ID, { texte: 'Bonjour' }, { id: 'x', role: 'LECTEUR' }),
      {
        status: 403,
      },
    );
  });

  it('un client ne commente que les tickets qu’il voit : ticket invisible ou inexistant, 404', async () => {
    const ecriture = mock.method(Ticket, 'findOneAndUpdate', () => requete(null));
    await assert.rejects(ajouterCommentaire(TICKET_ID, { texte: 'Bonjour' }, CLIENT), {
      status: 404,
    });
    // Le filtre de visibilité est dans la mise à jour : demandeur, suiveur ou en copie
    const [filtre] = ecriture.mock.calls[0].arguments;
    assert.deepEqual(filtre, {
      _id: TICKET_ID,
      $or: [{ demandeur: CLIENT.id }, { suiveurs: CLIENT.id }, { enCopie: CLIENT.id }],
    });
  });

  it('ajoute le commentaire avec l’auteur du jeton et renvoie la fiche', async () => {
    const ecriture = mock.method(Ticket, 'findOneAndUpdate', () =>
      requete({ _id: TICKET_ID, statut: 'EN_COURS' }),
    );
    mock.method(Ticket, 'findById', () => requete(ticketLu()));
    const ticket = await ajouterCommentaire(TICKET_ID, { texte: ' Merci ' }, CLIENT, MAINTENANT);
    const [, miseAJour, options] = ecriture.mock.calls[0].arguments;
    assert.deepEqual(miseAJour, {
      $push: {
        commentaires: { auteur: CLIENT.id, texte: 'Merci', interne: false, date: MAINTENANT },
      },
    });
    // Commentaire public : updatedAt avance (« Dernière modification »)
    assert.equal(options.timestamps, true);
    assert.equal(ticket.reference, 'VIG-0027');
  });
});

// Note de satisfaction (VIGIE-25) : demandeur seul, ticket terminé, une semaine après la clôture,
// modifiable 10 minutes puis définitive (décisions du 09/12)
const SUIVEUR = { id: '665a1f0c2b7e4a0000000002', role: 'CLIENT' };
// Clos 2 jours avant MAINTENANT : encore dans la semaine
const CLOTURE = new Date('2026-11-18T10:00:00Z');
const TERMINE = {
  statut: 'TERMINE',
  demandeur: CLIENT.id,
  suiveurs: [SUIVEUR.id],
  enCopie: [],
  dateCloture: CLOTURE,
};
const JOUR = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;

describe('verifierSatisfaction', () => {
  const verifier = (donnees, utilisateur = CLIENT, actuel = TERMINE, maintenant = MAINTENANT) =>
    verifierSatisfaction(actuel, donnees, utilisateur, maintenant);

  it('accepte les entiers de 1 à 5', () => {
    for (const note of [1, 2, 3, 4, 5]) {
      assert.deepEqual(verifier({ satisfaction: note }), { note, premiere: true });
    }
  });

  it('refuse 0, 6, une décimale, du texte ou une note absente : 400', () => {
    for (const satisfaction of [0, 6, -1, 4.5, '4', null, undefined, NaN, true]) {
      assert.throws(() => verifier({ satisfaction }), { status: 400 });
    }
    assert.throws(() => verifier(undefined), { status: 400 });
  });

  it('le demandeur seul : 403 pour un suiveur, le support et le lecteur', () => {
    const autres = [
      SUIVEUR,
      GESTIONNAIRE,
      { id: 'x', role: 'ADMIN' },
      { id: 'x', role: 'LECTEUR' },
      // Un gestionnaire qui serait lui-même demandeur ne note pas le support dont il fait partie
      { id: CLIENT.id, role: 'GESTIONNAIRE' },
    ];
    for (const utilisateur of autres) {
      assert.throws(() => verifier({ satisfaction: 4 }, utilisateur), { status: 403 });
    }
  });

  it('ticket terminé seulement : 409 sinon, abandonné compris', () => {
    for (const statut of ['NOUVEAU', 'EN_COURS', 'EN_ATTENTE_DEMANDEUR', 'ABANDONNE']) {
      assert.throws(() => verifier({ satisfaction: 4 }, CLIENT, { ...TERMINE, statut }), {
        status: 409,
        message: 'Seul un ticket terminé peut être noté',
      });
    }
  });

  it('déjà noté : corrigeable pendant 10 minutes après la première note', () => {
    const note = { ...TERMINE, satisfaction: 2, dateSatisfaction: MAINTENANT };
    const dans10min = new Date(MAINTENANT.getTime() + 10 * MINUTE);
    assert.deepEqual(verifier({ satisfaction: 5 }, CLIENT, note, dans10min), {
      note: 5,
      premiere: false,
    });
  });

  it('déjà noté depuis plus de 10 minutes : définitive, 409', () => {
    const note = { ...TERMINE, satisfaction: 2, dateSatisfaction: MAINTENANT };
    const apres = new Date(MAINTENANT.getTime() + 10 * MINUTE + 1);
    assert.throws(() => verifier({ satisfaction: 5 }, CLIENT, note, apres), {
      status: 409,
      message:
        'Vous avez déjà noté ce ticket : la note ne se modifie que 10 minutes après l’avoir donnée',
    });
    // Une note sans heure (donnée avant ce changement) n'est pas modifiable
    assert.throws(() => verifier({ satisfaction: 5 }, CLIENT, { ...TERMINE, satisfaction: 2 }), {
      status: 409,
    });
  });

  it('une correction reste permise juste après la fin de la semaine', () => {
    const limite = new Date(CLOTURE.getTime() + 7 * JOUR);
    const note = { ...TERMINE, satisfaction: 2, dateSatisfaction: limite };
    const ensuite = new Date(limite.getTime() + 5 * MINUTE);
    assert.equal(verifier({ satisfaction: 4 }, CLIENT, note, ensuite).note, 4);
  });

  it('une semaine pour noter, depuis la dernière clôture : 409 au-delà', () => {
    const limite = new Date(CLOTURE.getTime() + 7 * JOUR);
    assert.equal(verifier({ satisfaction: 3 }, CLIENT, TERMINE, limite).note, 3);
    assert.throws(
      () => verifier({ satisfaction: 3 }, CLIENT, TERMINE, new Date(limite.getTime() + 1)),
      { status: 409, message: 'Le délai de 7 jours pour noter ce ticket est dépassé' },
    );
  });

  it('accepte un demandeur peuplé ({ _id, nom, prenom })', () => {
    const peuple = { ...TERMINE, demandeur: { _id: CLIENT.id, nom: 'Diallo' } };
    assert.equal(verifier({ satisfaction: 2 }, CLIENT, peuple).note, 2);
  });
});

describe('noterSatisfaction', () => {
  it('enregistre la note avec l’état attendu dans le filtre, sans historique', async () => {
    mock.method(Ticket, 'findById', () => requete(ticketLu(TERMINE)));
    const ecriture = mock.method(Ticket, 'findOneAndUpdate', () =>
      requete({ _id: TICKET_ID, statut: 'TERMINE', demandeur: CLIENT.id }),
    );
    await noterSatisfaction(TICKET_ID, { satisfaction: 4 }, CLIENT, MAINTENANT);
    const [filtre, miseAJour] = ecriture.mock.calls[0].arguments;
    // Pas encore noté, toujours terminé, clos depuis moins d'une semaine
    assert.deepEqual(filtre, {
      _id: TICKET_ID,
      demandeur: CLIENT.id,
      statut: 'TERMINE',
      satisfaction: null,
      dateCloture: { $gte: new Date(MAINTENANT.getTime() - 7 * JOUR) },
    });
    // Ni historique ni statut : la note et son heure, qui ouvre les 10 minutes de correction
    assert.deepEqual(miseAJour, { $set: { satisfaction: 4, dateSatisfaction: MAINTENANT } });
  });

  it('correction dans les 10 minutes : filtre sur l’heure de la première note, heure inchangée', async () => {
    const premiere = new Date(MAINTENANT.getTime() - 3 * MINUTE);
    mock.method(Ticket, 'findById', () =>
      requete(ticketLu({ ...TERMINE, satisfaction: 2, dateSatisfaction: premiere })),
    );
    const ecriture = mock.method(Ticket, 'findOneAndUpdate', () =>
      requete({ _id: TICKET_ID, statut: 'TERMINE', demandeur: CLIENT.id }),
    );
    await noterSatisfaction(TICKET_ID, { satisfaction: 5 }, CLIENT, MAINTENANT);
    const [filtre, miseAJour] = ecriture.mock.calls[0].arguments;
    assert.deepEqual(filtre, {
      _id: TICKET_ID,
      demandeur: CLIENT.id,
      statut: 'TERMINE',
      dateSatisfaction: { $gte: new Date(MAINTENANT.getTime() - 10 * MINUTE) },
    });
    // La fenêtre part de la première note : une correction ne la prolonge pas
    assert.deepEqual(miseAJour, { $set: { satisfaction: 5 } });
  });

  it('déjà noté depuis plus de 10 minutes : 409, rien n’est écrit', async () => {
    const ancienne = new Date(MAINTENANT.getTime() - 11 * MINUTE);
    mock.method(Ticket, 'findById', () =>
      requete(ticketLu({ ...TERMINE, satisfaction: 2, dateSatisfaction: ancienne })),
    );
    const ecriture = mock.method(Ticket, 'findOneAndUpdate', () => requete(null));
    await assert.rejects(noterSatisfaction(TICKET_ID, { satisfaction: 5 }, CLIENT, MAINTENANT), {
      status: 409,
    });
    assert.equal(ecriture.mock.callCount(), 0);
  });

  it('ticket inexistant ou invisible pour un autre client : 404, rien n’est écrit', async () => {
    const ecriture = mock.method(Ticket, 'findOneAndUpdate', () => requete(null));
    mock.method(Ticket, 'findById', () => requete(null));
    await assert.rejects(noterSatisfaction(TICKET_ID, { satisfaction: 4 }, CLIENT), {
      status: 404,
    });
    mock.method(Ticket, 'findById', () => requete(ticketLu(TERMINE)));
    const autreClient = { id: '665a1f0c2b7e4a0000000099', role: 'CLIENT' };
    await assert.rejects(noterSatisfaction(TICKET_ID, { satisfaction: 4 }, autreClient), {
      status: 404,
    });
    await assert.rejects(noterSatisfaction('pas-un-id', { satisfaction: 4 }, CLIENT), {
      status: 404,
    });
    assert.equal(ecriture.mock.callCount(), 0);
  });

  it('suiveur, support ou lecteur : 403 ; ticket pas terminé : 409', async () => {
    mock.method(Ticket, 'findById', () => requete(ticketLu(TERMINE)));
    for (const utilisateur of [SUIVEUR, GESTIONNAIRE, { id: 'x', role: 'LECTEUR' }]) {
      await assert.rejects(
        noterSatisfaction(TICKET_ID, { satisfaction: 4 }, utilisateur, MAINTENANT),
        { status: 403 },
      );
    }
    mock.method(Ticket, 'findById', () => requete(ticketLu({ ...TERMINE, statut: 'EN_COURS' })));
    await assert.rejects(noterSatisfaction(TICKET_ID, { satisfaction: 4 }, CLIENT, MAINTENANT), {
      status: 409,
    });
  });

  it('noté ou rouvert entre la lecture et l’écriture : 409', async () => {
    mock.method(Ticket, 'findById', () => requete(ticketLu(TERMINE)));
    mock.method(Ticket, 'findOneAndUpdate', () => requete(null));
    await assert.rejects(noterSatisfaction(TICKET_ID, { satisfaction: 4 }, CLIENT, MAINTENANT), {
      status: 409,
    });
  });
});

// Notes internes (VIGIE-47)
const NOTE = {
  _id: 'c2',
  auteur: { _id: GESTIONNAIRE.id, prenom: 'Karim', nom: 'Benali', role: 'GESTIONNAIRE' },
  texte: 'Même cause que l’incident du 3 nov.',
  interne: true,
};
const PUBLIC = { _id: 'c1', auteur: { _id: CLIENT.id }, texte: 'Merci', interne: false };

describe('verifierNoteInterne', () => {
  it('sans drapeau : commentaire public', () => {
    assert.equal(verifierNoteInterne({ texte: 'Bonjour' }, CLIENT), false);
    assert.equal(verifierNoteInterne({ texte: 'Bonjour', interne: false }, CLIENT), false);
  });

  it('le support (GESTIONNAIRE, ADMIN) peut écrire une note interne', () => {
    for (const role of ['GESTIONNAIRE', 'ADMIN']) {
      assert.equal(verifierNoteInterne({ interne: true }, { id: 'x', role }), true, role);
    }
  });

  it('un CLIENT qui envoie le drapeau : 403, le rôle vient du jeton', () => {
    assert.throws(() => verifierNoteInterne({ interne: true }, CLIENT), { status: 403 });
    // Un rôle glissé dans le corps de la requête ne change rien
    assert.throws(() => verifierNoteInterne({ interne: true, role: 'ADMIN' }, CLIENT), {
      status: 403,
    });
  });

  it('drapeau qui n’est pas un booléen : 400', () => {
    for (const interne of ['true', 1, null, {}]) {
      assert.throws(() => verifierNoteInterne({ interne }, GESTIONNAIRE), { status: 400 });
    }
  });
});

describe('roomsDuCommentaire', () => {
  const ticket = { _id: TICKET_ID, demandeur: CLIENT.id, suiveurs: [SOPHIE], enCopie: [] };

  it('note interne : uniquement la room ticket:<id>:interne', () => {
    const rooms = roomsDuCommentaire(ticket, true);
    assert.deepEqual(rooms, [`ticket:${TICKET_ID}:interne`]);
    // Ni la room du ticket (demandeur, suiveurs), ni une room personnelle
    assert.ok(!rooms.includes(`ticket:${TICKET_ID}`));
    assert.ok(rooms.every((room) => !room.startsWith('user:')));
  });

  it('commentaire public : la fiche, le support, le pilotage et les personnes concernées', () => {
    assert.deepEqual(roomsDuCommentaire(ticket, false), [
      `ticket:${TICKET_ID}`,
      'support',
      'pilotage',
      `user:${CLIENT.id}`,
      `user:${SOPHIE}`,
    ]);
  });
});

describe('ajouterCommentaire : note interne', () => {
  it('un CLIENT ne peut pas écrire de note interne : 403, rien n’est écrit', async () => {
    const ecriture = mock.method(Ticket, 'findOneAndUpdate', () => requete(null));
    await assert.rejects(ajouterCommentaire(TICKET_ID, { texte: 'Psst', interne: true }, CLIENT), {
      status: 403,
    });
    assert.equal(ecriture.mock.callCount(), 0);
  });

  it('le gestionnaire enregistre la note, sans changer updatedAt, et la relit', async () => {
    const ecriture = mock.method(Ticket, 'findOneAndUpdate', () =>
      requete({ _id: TICKET_ID, statut: 'EN_COURS', demandeur: CLIENT.id }),
    );
    mock.method(Ticket, 'findById', () => requete(ticketLu({ commentaires: [PUBLIC, NOTE] })));
    mock.method(Ticket, 'find', () => requete([]));
    const ticket = await ajouterCommentaire(
      TICKET_ID,
      { texte: NOTE.texte, interne: true },
      GESTIONNAIRE,
      MAINTENANT,
    );
    const [, miseAJour, options] = ecriture.mock.calls[0].arguments;
    assert.deepEqual(miseAJour.$push.commentaires, {
      auteur: GESTIONNAIRE.id,
      texte: NOTE.texte,
      interne: true,
      date: MAINTENANT,
    });
    // Le demandeur verrait « Dernière modification » changer : updatedAt reste tel quel
    assert.equal(options.timestamps, false);
    assert.deepEqual(
      ticket.commentaires.map((c) => c._id),
      ['c1', 'c2'],
    );
  });

  it('la réponse au commentaire d’un CLIENT ne contient pas les notes internes', async () => {
    mock.method(Ticket, 'findOneAndUpdate', () =>
      requete({ _id: TICKET_ID, statut: 'EN_COURS', demandeur: CLIENT.id }),
    );
    mock.method(Ticket, 'findById', () => requete(ticketLu({ commentaires: [NOTE, PUBLIC] })));
    const ticket = await ajouterCommentaire(TICKET_ID, { texte: 'Merci' }, CLIENT, MAINTENANT);
    assert.deepEqual(
      ticket.commentaires.map((c) => c._id),
      ['c1'],
    );
    assert.ok(ticket.commentaires.every((c) => !c.interne));
  });
});
