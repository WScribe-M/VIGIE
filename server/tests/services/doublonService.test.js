import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const {
  CHAMP_CONCERNE,
  CHAMP_DOUBLON,
  chercherPrincipaux,
  motifSansAccent,
  preparerDoublon,
  verifierDoublon,
  SUGGESTIONS_MAX,
  chercherSimilaires,
  preparerRattachement,
  rejoindreTicket,
  texteRecherche,
  sansMotsGeneriques,
  titreCorrespond,
  verifierRattachement,
  versSuggestion,
} = await import('../../src/services/doublonService.js');
const { Ticket } = await import('../../src/models/index.js');
const { CHAMPS_HISTORIQUE } = await import('../../src/models/constantes.js');

const CLIENT = { id: '665a1f0c2b7e4a0000000001', role: 'CLIENT' };
const AUTRE_CLIENT = '665a1f0c2b7e4a0000000002';
const TICKET_ID = '665a1f0c2b7e4a00000000a1';

// Ticket complet tel qu'il est en base : tout ce qui ne doit jamais sortir d'une suggestion
function ticketComplet(champs = {}) {
  return {
    _id: TICKET_ID,
    numero: 27,
    titre: 'Coupure VPN sur le site de Lyon',
    description: 'Que se passe-t-il ?\nLe VPN coupe toutes les 5 minutes',
    service: { _id: '665a1f0c2b7e4a0000000051', nom: 'VPN' },
    statut: 'NOUVEAU',
    createdAt: new Date('2026-11-20T09:00:00Z'),
    demandeur: AUTRE_CLIENT,
    technicien: '665a1f0c2b7e4a0000000009',
    suiveurs: [],
    enCopie: [],
    commentaires: [{ texte: 'Bonjour' }],
    piecesJointes: [{ nomOriginal: 'capture.png' }],
    historique: [],
    score: 1.5,
    ...champs,
  };
}

// Simule une requête Mongoose chaînable (select, populate, sort, limit, lean)
function requete(resultat, appels = {}) {
  const chaine = {
    select: (champs) => ((appels.select = champs), chaine),
    populate: () => chaine,
    sort: (tri) => ((appels.sort = tri), chaine),
    limit: (n) => ((appels.limit = n), chaine),
    lean: async () => resultat,
  };
  return chaine;
}

afterEach(() => mock.restoreAll());

describe('texteRecherche', () => {
  it('ne cherche rien sous 3 caractères (espaces ignorés)', () => {
    assert.equal(texteRecherche(undefined), null);
    assert.equal(texteRecherche(''), null);
    assert.equal(texteRecherche('  vp  '), null);
    assert.equal(texteRecherche('vpn'), 'vpn');
  });

  it('neutralise les guillemets et le tiret, qui ont un sens pour $text', () => {
    assert.equal(texteRecherche('wi-fi "coupé'), 'wi fi  coupé');
    assert.equal(texteRecherche('-vpn'), 'vpn');
  });

  it('refuse un titre qui n’est pas un texte (paramètre répété)', () => {
    assert.throws(() => texteRecherche(['vpn', 'erp']), { status: 400 });
  });

  it('coupe un texte démesuré à la longueur d’un titre', () => {
    assert.equal(texteRecherche('a'.repeat(500)).length, 120);
  });
});

describe('versSuggestion (plan A du cadrage 9.3)', () => {
  it('ne renvoie que le titre, le service, le statut et la date d’ouverture', () => {
    const suggestion = versSuggestion(ticketComplet(), CLIENT);
    assert.deepEqual(suggestion, {
      _id: TICKET_ID,
      titre: 'Coupure VPN sur le site de Lyon',
      service: { nom: 'VPN' },
      statut: 'NOUVEAU',
      createdAt: new Date('2026-11-20T09:00:00Z'),
      dejaConcerne: false,
    });
  });

  it('ne divulgue ni description, ni demandeur, ni commentaires, ni pièces jointes, ni concernés', () => {
    const suggestion = versSuggestion(ticketComplet({ suiveurs: [AUTRE_CLIENT] }), CLIENT);
    for (const champ of [
      'description',
      'demandeur',
      'technicien',
      'commentaires',
      'piecesJointes',
      'suiveurs',
      'enCopie',
      'historique',
      'numero',
      'concernes',
    ]) {
      assert.equal(champ in suggestion, false, champ);
    }
  });

  it('signale un ticket que le client suit déjà (demandeur, suiveur ou en copie)', () => {
    assert.equal(
      versSuggestion(ticketComplet({ demandeur: CLIENT.id }), CLIENT).dejaConcerne,
      true,
    );
    assert.equal(
      versSuggestion(ticketComplet({ suiveurs: [CLIENT.id] }), CLIENT).dejaConcerne,
      true,
    );
    assert.equal(
      versSuggestion(ticketComplet({ enCopie: [CLIENT.id] }), CLIENT).dejaConcerne,
      true,
    );
  });
});

describe('chercherSimilaires', () => {
  it('ne cherche pas en base sous 3 caractères', async () => {
    const find = mock.method(Ticket, 'find', () => requete([]));
    assert.deepEqual(await chercherSimilaires('vp', CLIENT), []);
    assert.equal(find.mock.callCount(), 0);
  });

  it('cherche les tickets ouverts par l’index textuel, 3 au plus, les plus proches d’abord', async () => {
    const appels = {};
    const find = mock.method(Ticket, 'find', () => requete([ticketComplet()], appels));
    const suggestions = await chercherSimilaires('vpn ne marche plus', CLIENT);

    const [filtre] = find.mock.calls[0].arguments;
    assert.deepEqual(filtre, {
      $text: { $search: 'vpn ne plus' },
      statut: { $nin: ['TERMINE', 'ABANDONNE'] },
    });
    // Plus de candidats que de suggestions : le filtre sur le titre en écarte une partie
    assert.ok(appels.limit > SUGGESTIONS_MAX);
    assert.equal(SUGGESTIONS_MAX, 3);
    assert.deepEqual(appels.sort, { score: { $meta: 'textScore' } });
    // Projection : jamais la description, les commentaires ni les pièces jointes
    assert.doesNotMatch(appels.select, /description|commentaires|piecesJointes|historique/);
    assert.equal(suggestions.length, 1);
    assert.equal('description' in suggestions[0], false);
  });

  it('écarte un ticket trouvé seulement par sa description, et garde 3 suggestions au plus', async () => {
    const parDescription = ticketComplet({
      _id: '665a1f0c2b7e4a00000000a9',
      titre: 'Imprimante bloquée',
      description: 'Awa Diallo ne peut plus imprimer',
    });
    const candidats = [parDescription, ...Array.from({ length: 5 }, () => ticketComplet())];
    mock.method(Ticket, 'find', () => requete(candidats));
    const suggestions = await chercherSimilaires('Awa Diallo VPN', CLIENT);
    assert.equal(suggestions.length, SUGGESTIONS_MAX);
    assert.ok(suggestions.every((s) => s.titre !== 'Imprimante bloquée'));
  });
});

describe('titreCorrespond (titre seul, décision du 20/11)', () => {
  it('rapproche les titres qui partagent un mot, sans tenir compte des accents ni du pluriel', () => {
    assert.equal(titreCorrespond('Coupure VPN sur le site de Lyon', 'vpn ne marche plus'), true);
    assert.equal(titreCorrespond('Connexions ERP impossibles', 'connexion à l’erp'), true);
    assert.equal(titreCorrespond('Écran noir', 'ecran'), true);
  });

  it('ne rapproche pas sur un mot vide ni sur un mot absent du titre', () => {
    assert.equal(titreCorrespond('Imprimante bloquée', 'Awa Diallo'), false);
    assert.equal(titreCorrespond('Pas de réseau dans les bureaux', 'les pas'), false);
  });
});

describe('mots génériques (VIGIE-55)', () => {
  const TITRES = ['Pb VPN', 'Pb impression', 'Problème d’imprimante', 'Problème d’accès à Excel'];

  it('« pb avec excel » et « Problème avec Excel » ne rapprochent que les titres sur Excel', () => {
    for (const recherche of ['pb avec excel', 'Problème avec Excel']) {
      assert.deepEqual(
        TITRES.filter((titre) => titreCorrespond(titre, recherche)),
        ['Problème d’accès à Excel'],
      );
    }
  });

  it('un mot significatif commun rapproche toujours : « Problème de VPN » trouve les tickets VPN', () => {
    assert.equal(titreCorrespond('Pb VPN', 'Problème de VPN'), true);
    assert.equal(titreCorrespond('Coupure VPN sur le site de Lyon', 'Problème de VPN'), true);
  });

  it('ignore les pluriels, les accents et les majuscules', () => {
    const titre = 'Pbs, SOUCIS et Erreurs : bugs impossibles';
    for (const mot of ['pb', 'PROBLÈMES', 'Soucis', 'bug', 'ERREUR', 'impossible', 'marche']) {
      assert.equal(titreCorrespond(titre, mot), false, mot);
    }
    assert.equal(titreCorrespond('Ça ne fonctionne pas', 'fonctionne'), false);
  });

  it('un titre composé de mots génériques seuls ne rapproche rien', () => {
    assert.equal(titreCorrespond('Pb VPN', 'Problème'), false);
    assert.equal(titreCorrespond('Problème d’imprimante', 'pb'), false);
    assert.equal(titreCorrespond('Problème d’imprimante', 'Problème bug erreur'), false);
  });

  it('sansMotsGeneriques : retire les mots génériques de la recherche', () => {
    assert.equal(sansMotsGeneriques('pb avec excel'), 'avec excel');
    assert.equal(sansMotsGeneriques('Problèmes: VPN'), 'VPN');
    assert.equal(sansMotsGeneriques('Problème'), null);
    assert.equal(sansMotsGeneriques('Pb souci'), null);
    // Mots collés par une apostrophe ou une barre oblique : découpés comme racines()
    assert.equal(sansMotsGeneriques("Message d'erreur Outlook"), 'Message d Outlook');
    assert.equal(sansMotsGeneriques('Pb/VPN'), 'VPN');
    assert.equal(sansMotsGeneriques("Problème d'erreur"), null);
  });

  it('chercherSimilaires : n’envoie que les mots significatifs à MongoDB', async () => {
    const find = mock.method(Ticket, 'find', () => requete([]));
    await chercherSimilaires('Problème avec Excel', CLIENT);
    assert.equal(find.mock.calls[0].arguments[0].$text.$search, 'avec Excel');
  });

  it('chercherSimilaires : un titre générique seul ne cherche rien en base', async () => {
    const find = mock.method(Ticket, 'find', () => requete([ticketComplet()]));
    assert.deepEqual(await chercherSimilaires('Problème', CLIENT), []);
    assert.deepEqual(await chercherSimilaires('Pb', CLIENT), []);
    assert.equal(find.mock.callCount(), 0);
  });
});

describe('verifierRattachement', () => {
  it('ticket inexistant : 404', () => {
    assert.throws(() => verifierRattachement(null, CLIENT), { status: 404 });
  });

  it('ticket clos (terminé ou abandonné) : 409, on déclare un nouveau ticket', () => {
    for (const statut of ['TERMINE', 'ABANDONNE']) {
      assert.throws(() => verifierRattachement(ticketComplet({ statut }), CLIENT), {
        status: 409,
      });
    }
  });

  it('son propre ticket : 409', () => {
    assert.throws(() => verifierRattachement(ticketComplet({ demandeur: CLIENT.id }), CLIENT), {
      status: 409,
    });
  });

  it('ticket ouvert d’un autre demandeur : accepté, quel que soit le statut ouvert', () => {
    for (const statut of ['NOUVEAU', 'EN_COURS', 'EN_ATTENTE_DEMANDEUR']) {
      assert.equal(verifierRattachement(ticketComplet({ statut }), CLIENT), false);
    }
  });

  it('déjà suiveur : accepté sans nouvel effet', () => {
    assert.equal(verifierRattachement(ticketComplet({ suiveurs: [CLIENT.id] }), CLIENT), true);
  });
});

describe('preparerRattachement', () => {
  const maintenant = new Date('2026-11-20T10:00:00Z');
  const { filtre, miseAJour } = preparerRattachement(TICKET_ID, CLIENT, maintenant);

  it('n’écrit que si le ticket est encore ouvert et le client pas encore suiveur', () => {
    assert.deepEqual(filtre, {
      _id: TICKET_ID,
      statut: { $nin: ['TERMINE', 'ABANDONNE'] },
      demandeur: { $ne: CLIENT.id },
      suiveurs: { $ne: CLIENT.id },
    });
  });

  it('ajoute le suiveur sans doublon et trace un doublon évité dans l’historique', () => {
    assert.deepEqual(miseAJour.$addToSet, { suiveurs: CLIENT.id });
    assert.deepEqual(miseAJour.$push.historique, {
      auteur: CLIENT.id,
      champ: CHAMP_CONCERNE,
      ancienneValeur: null,
      nouvelleValeur: CLIENT.id,
      date: maintenant,
    });
  });

  it('ne crée pas de ticket et ne touche ni au statut ni à la priorité', () => {
    assert.equal(miseAJour.$set, undefined);
  });
});

describe('rejoindreTicket', () => {
  it('identifiant invalide : 404 sans lecture en base', async () => {
    const findById = mock.method(Ticket, 'findById', () => requete(null));
    await assert.rejects(rejoindreTicket('abc', CLIENT), { status: 404 });
    assert.equal(findById.mock.callCount(), 0);
  });

  it('rattache le client et renvoie la référence et le nombre de concernés', async () => {
    mock.method(Ticket, 'findById', () => requete(ticketComplet({ suiveurs: [AUTRE_CLIENT] })));
    const ecriture = mock.method(Ticket, 'findOneAndUpdate', () =>
      requete(ticketComplet({ suiveurs: [AUTRE_CLIENT, CLIENT.id] })),
    );
    const resultat = await rejoindreTicket(TICKET_ID, CLIENT);
    assert.equal(ecriture.mock.callCount(), 1);
    assert.deepEqual(resultat, { _id: TICKET_ID, reference: 'VIG-0027', concernes: 3 });
  });

  it('déjà suiveur : idempotent, aucune écriture (pas compté deux fois)', async () => {
    mock.method(Ticket, 'findById', () => requete(ticketComplet({ suiveurs: [CLIENT.id] })));
    const ecriture = mock.method(Ticket, 'findOneAndUpdate', () => requete(null));
    const resultat = await rejoindreTicket(TICKET_ID, CLIENT);
    assert.equal(ecriture.mock.callCount(), 0);
    assert.equal(resultat.concernes, 2);
  });

  it('double clic : le second appel trouve le client déjà suiveur et réussit', async () => {
    let lectures = 0;
    mock.method(Ticket, 'findById', () =>
      requete(ticketComplet({ suiveurs: lectures++ === 0 ? [] : [CLIENT.id] })),
    );
    mock.method(Ticket, 'findOneAndUpdate', () => requete(null));
    const resultat = await rejoindreTicket(TICKET_ID, CLIENT);
    assert.equal(resultat.concernes, 2);
  });

  it('ticket clos entre la lecture et l’écriture : 409', async () => {
    let lectures = 0;
    mock.method(Ticket, 'findById', () =>
      requete(ticketComplet({ statut: lectures++ === 0 ? 'EN_COURS' : 'TERMINE' })),
    );
    mock.method(Ticket, 'findOneAndUpdate', () => requete(null));
    await assert.rejects(rejoindreTicket(TICKET_ID, CLIENT), { status: 409 });
  });
});

// Sans cela, le schéma refuse tout save() d'un ticket rejoint (correction du domaine en 500)
it('« concerne » est un champ d’historique autorisé par le schéma', () => {
  assert.ok(CHAMPS_HISTORIQUE.includes(CHAMP_CONCERNE));
});

describe('Doublon marqué par le support (VIGIE-16)', () => {
  const GESTIONNAIRE = { id: '665a1f0c2b7e4a0000000002', role: 'GESTIONNAIRE' };
  const AWA = '665a1f0c2b7e4a0000000001';
  const LEA = '665a1f0c2b7e4a0000000009';
  const KARIM = '665a1f0c2b7e4a0000000007';
  const maintenant = new Date(2026, 11, 8, 11, 0);
  const doublon = {
    _id: '665a1f0c2b7e4a00000000d2',
    numero: 26,
    statut: 'NOUVEAU',
    demandeur: AWA,
    suiveurs: [LEA],
  };
  const principal = {
    _id: '665a1f0c2b7e4a00000000d1',
    numero: 24,
    statut: 'EN_COURS',
    demandeur: KARIM,
    suiveurs: [],
  };
  const preparer = (d = doublon, p = principal) => preparerDoublon(d, p, GESTIONNAIRE, maintenant);
  const refuse = (d, p, status, message) =>
    assert.throws(
      () => verifierDoublon(d, p),
      (err) => {
        assert.equal(err.status, status);
        if (message) assert.match(err.message, message);
        return true;
      },
    );

  it('« doublon » est un champ d’historique autorisé par le schéma', () => {
    assert.ok(CHAMPS_HISTORIQUE.includes(CHAMP_DOUBLON));
  });

  it('abandonne le doublon avec un lien vers le principal et un motif pour son demandeur', () => {
    const { filtre, miseAJour } = preparer().doublon;
    assert.deepEqual(miseAJour.$set, {
      statut: 'ABANDONNE',
      dateStatut: maintenant,
      dateCloture: maintenant,
      doublonDe: principal._id,
    });
    assert.equal(miseAJour.$push.historique.ancienneValeur, 'NOUVEAU');
    assert.equal(miseAJour.$push.historique.nouvelleValeur, 'ABANDONNE');
    assert.equal(miseAJour.$push.historique.motif, 'rattaché à VIG-0024 (doublon)');
    // État lu dans le filtre : un double clic ne rattache pas deux fois
    assert.deepEqual(filtre, { _id: doublon._id, statut: 'NOUVEAU', doublonDe: null });
  });

  it('fait suivre le principal par le demandeur et les suiveurs du doublon', () => {
    const { miseAJour } = preparer().principal;
    assert.deepEqual(miseAJour.$addToSet, { suiveurs: { $each: [AWA, LEA] } });
    assert.equal(miseAJour.$push.historique.champ, CHAMP_DOUBLON);
    assert.equal(miseAJour.$push.historique.nouvelleValeur, 'VIG-0026');
    assert.equal(miseAJour.$push.historique.auteur, GESTIONNAIRE.id);
  });

  it('n’ajoute pas le demandeur du principal à ses propres suiveurs', () => {
    const { miseAJour } = preparer({ ...doublon, demandeur: KARIM, suiveurs: [] }).principal;
    assert.deepEqual(miseAJour.$addToSet.suiveurs.$each, []);
  });

  it('refuse un ticket rattaché à lui-même (400)', () => {
    refuse(doublon, { ...principal, _id: doublon._id }, 400, /lui-même/);
  });

  it('refuse un ticket déjà clos ou un principal clos (409)', () => {
    for (const statut of ['TERMINE', 'ABANDONNE']) {
      refuse({ ...doublon, statut }, principal, 409, /déjà clos/);
      refuse(doublon, { ...principal, statut }, 409, /principal est clos/);
    }
  });

  it('accepte un doublon en attente du demandeur', () => {
    assert.doesNotThrow(() =>
      verifierDoublon({ ...doublon, statut: 'EN_ATTENTE_DEMANDEUR' }, principal),
    );
  });
});

describe('chercherPrincipaux (VIGIE-16)', () => {
  const ID = '665a1f0c2b7e4a00000000d2';
  // Faux modèle : enregistre les filtres demandés et renvoie les tickets fournis
  function modele(trouves) {
    const appels = [];
    const chaine = (resultat) => {
      const c = {
        select: () => c,
        populate: () => c,
        sort: () => c,
        limit: () => c,
        lean: async () => resultat,
      };
      return c;
    };
    return {
      appels,
      findById: () => chaine({ _id: ID, titre: 'Coupure VPN à Lyon' }),
      findOne: (filtre) => (appels.push(filtre), chaine(trouves[0] ?? null)),
      find: (filtre) => (appels.push(filtre), chaine(trouves)),
    };
  }
  const ticket = {
    _id: 'p1',
    numero: 24,
    titre: 'VPN inaccessible',
    statut: 'EN_COURS',
    suiveurs: ['a', 'b'],
    technicien: null,
  };

  it('sans saisie, cherche les tickets ouverts au titre proche, sans le ticket lui-même', async () => {
    const m = modele([ticket]);
    const resultats = await chercherPrincipaux(ID, undefined, m);
    assert.equal(m.appels[0].$text.$search, 'Coupure VPN à Lyon');
    assert.deepEqual(m.appels[0]._id, { $ne: ID });
    assert.ok(m.appels[0].statut.$nin.includes('ABANDONNE'));
    assert.deepEqual(resultats, [
      {
        _id: 'p1',
        reference: 'VIG-0024',
        titre: 'VPN inaccessible',
        statut: 'EN_COURS',
        technicien: null,
        concernes: 3,
      },
    ]);
  });

  it('cherche par numéro quand la saisie en est un', async () => {
    const m = modele([ticket]);
    await chercherPrincipaux(ID, 'vig-24', m);
    assert.equal(m.appels[0].numero, 24);
  });

  it('cherche des morceaux de mots dans le titre pendant la frappe, sans lire « ( » comme une expression', async () => {
    const m = modele([ticket]);
    await chercherPrincipaux(ID, '  impri  2e ', m);
    const [impri, etage] = m.appels[0].$and.map((critere) => critere.titre);
    assert.ok(impri.test('Imprimante du 2e étage bloquée'));
    assert.ok(etage.test('Imprimante du 2e étage bloquée'));
    assert.ok(!impri.test('VPN coupé'));
    assert.ok(m.appels[0].statut.$nin.includes('TERMINE'));
    await chercherPrincipaux(ID, 'erreur (', m);
    assert.ok(m.appels[1].$and[1].titre.test('Erreur (code 12)'));
  });

  it('ignore les accents et les majuscules, dans la saisie comme dans le titre', () => {
    assert.ok(motifSansAccent('etage').test('Imprimante du 2e étage'));
    assert.ok(motifSansAccent('ÉTAGE').test('2e etage'));
    assert.ok(motifSansAccent('ecran').test('Écran externe non détecté'));
    assert.ok(motifSansAccent('[ç').test('Erreur [ça'));
    assert.ok(!motifSansAccent('etage').test('Imprimante bloquée'));
  });

  it('refuse une recherche qui n’est pas un texte (400) et un identifiant invalide (404)', async () => {
    await assert.rejects(chercherPrincipaux(ID, ['a'], modele([])), { status: 400 });
    await assert.rejects(chercherPrincipaux('abc', undefined, modele([])), { status: 404 });
  });
});
