import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const { filtreRecherche, ligneUtilisateur, validerUtilisateur, verifierModification } =
  await import('../../src/services/utilisateurService.js');

const { chercherCollegues } = await import('../../src/services/utilisateurService.js');
describe('filtreRecherche : annuaire des demandeurs (VIGIE-14)', () => {
  it('ne cherche que les comptes CLIENT actifs', () => {
    const filtre = filtreRecherche('léa');
    assert.equal(filtre.role, 'CLIENT');
    assert.equal(filtre.actif, true);
  });

  it('chaque mot doit se trouver dans le nom ou le prénom (« léa mar » trouve Léa Martin)', () => {
    const { $and } = filtreRecherche('léa mar');
    assert.equal($and.length, 2);
    const trouve = (condition, nom, prenom) =>
      condition.$or.some((critere) => critere.nom?.test(nom) || critere.prenom?.test(prenom));
    assert.ok($and.every((condition) => trouve(condition, 'Martin', 'Léa')));
    assert.ok(!$and.every((condition) => trouve(condition, 'Diallo', 'Awa')));
  });

  it('ne tient pas compte des accents : « lea mar » trouve Léa Martin', () => {
    const { $and } = filtreRecherche('lea mar');
    const trouve = (condition, nom, prenom) =>
      condition.$or.some((critere) => critere.nom?.test(nom) || critere.prenom?.test(prenom));
    assert.ok($and.every((condition) => trouve(condition, 'Martin', 'Léa')));
  });

  it('lit le texte tel quel : une expression régulière ne passe pas', () => {
    const { $and } = filtreRecherche('.*');
    assert.equal($and[0].$or[0].nom.test('Martin'), false);
  });

  it('refuse une recherche absente, trop courte, trop longue ou qui n’est pas un texte', () => {
    for (const q of ['', ' ', 'a', ' a ', 'x'.repeat(101), { $ne: '' }, undefined]) {
      assert.throws(() => filtreRecherche(q), { status: 400 }, String(q));
    }
  });
});

const valide = {
  prenom: ' Léa ',
  nom: 'Martin',
  email: ' Lea.Martin@Lamanu-Groupe.fr ',
  role: 'CLIENT',
  motDePasse: 'provisoire1',
};

const refuse = (fonction, message) => assert.throws(fonction, { status: 400, message });

describe('validerUtilisateur (VIGIE-37)', () => {
  it('à la création, nettoie les champs et met l’e-mail en minuscules', () => {
    assert.deepEqual(validerUtilisateur(valide, { creation: true }), {
      prenom: 'Léa',
      nom: 'Martin',
      email: 'lea.martin@lamanu-groupe.fr',
      role: 'CLIENT',
      motDePasse: 'provisoire1',
    });
  });

  it('à la création, tout est obligatoire', () => {
    for (const champ of ['prenom', 'nom', 'email', 'role']) {
      assert.throws(() => validerUtilisateur({ ...valide, [champ]: '' }, { creation: true }), {
        status: 400,
      });
    }
    refuse(
      () => validerUtilisateur({ ...valide, motDePasse: undefined }, { creation: true }),
      /Mot de passe provisoire : 8 caractères au minimum/,
    );
  });

  it('refuse un e-mail mal formé, un rôle inconnu, un mot de passe trop court ou trop long', () => {
    refuse(
      () => validerUtilisateur({ ...valide, email: 'lea@' }, { creation: true }),
      /E-mail invalide/,
    );
    refuse(
      () => validerUtilisateur({ ...valide, role: 'admin' }, { creation: true }),
      /Rôle invalide/,
    );
    refuse(() => validerUtilisateur({ ...valide, motDePasse: '1234567' }, { creation: true }), /8/);
    refuse(
      () => validerUtilisateur({ ...valide, motDePasse: 'x'.repeat(73) }, { creation: true }),
      /72/,
    );
    refuse(
      () => validerUtilisateur({ ...valide, prenom: 'x'.repeat(61) }, { creation: true }),
      /60/,
    );
  });

  it('en modification, ne garde que les champs envoyés (ni mot de passe, ni date de connexion)', () => {
    assert.deepEqual(
      validerUtilisateur({ role: 'LECTEUR', motDePasse: 'nouveau123', derniereConnexion: 'x' }),
      { role: 'LECTEUR' },
    );
    assert.deepEqual(validerUtilisateur({ actif: false }), { actif: false });
  });

  it('en modification, refuse un état qui n’est pas un booléen et une demande vide', () => {
    refuse(() => validerUtilisateur({ actif: 'false' }), /État invalide/);
    refuse(() => validerUtilisateur({}), /Aucune modification/);
    refuse(() => validerUtilisateur(null), /Données invalides/);
    refuse(() => validerUtilisateur({ role: { $ne: 'ADMIN' } }), /Rôle invalide/);
  });
});

describe('verifierModification : un administrateur ne se retire pas ses droits', () => {
  const admin = { id: '665a1f0c2b7e4a0000000001', role: 'ADMIN' };

  it('refuse de retirer son propre rôle ADMIN ou de désactiver son propre compte', () => {
    refuse(
      () => verifierModification(admin.id, { role: 'GESTIONNAIRE' }, admin),
      /propre rôle Administrateur/,
    );
    refuse(() => verifierModification(admin.id, { actif: false }, admin), /propre compte/);
  });

  it('accepte de modifier son nom, ou de garder le rôle ADMIN', () => {
    verifierModification(admin.id, { nom: 'Benali', role: 'ADMIN', actif: true }, admin);
  });

  it('accepte de changer le rôle ou de désactiver le compte d’un autre administrateur', () => {
    verifierModification('665a1f0c2b7e4a0000000002', { role: 'CLIENT', actif: false }, admin);
  });
});

describe('ligneUtilisateur', () => {
  it('ne renvoie jamais le mot de passe', () => {
    const ligne = ligneUtilisateur({
      _id: 'u1',
      ...valide,
      motDePasse: '$2b$10$hash',
      actif: true,
    });
    assert.equal('motDePasse' in ligne, false);
    assert.deepEqual(ligne, {
      _id: 'u1',
      prenom: ' Léa ',
      nom: 'Martin',
      email: valide.email,
      role: 'CLIENT',
      actif: true,
      derniereConnexion: null,
      enLigne: false,
      ticketsOuverts: 0,
    });
  });
});

describe('VIGIE-28 : annuaire minimal des collegues', () => {
  it('cherche seulement les clients actifs hors compte courant, et ne lit que les noms', async () => {
    let filtre, projection;
    const donnees = [{ _id: 'c2', prenom: 'Lea', nom: 'Martin' }];
    const resultat = await chercherCollegues('lea', 'c1', {
      chercher: (f) => {
        filtre = f;
        return {
          select: (p) => {
            projection = p;
            return { sort: () => ({ limit: () => ({ lean: async () => donnees }) }) };
          },
        };
      },
    });
    assert.equal(filtre.role, 'CLIENT');
    assert.equal(filtre.actif, true);
    assert.deepEqual(filtre._id, { $ne: 'c1' });
    assert.equal(projection, '_id prenom nom');
    assert.deepEqual(resultat, donnees);
  });
  it('refuse une recherche trop courte', async () => {
    await assert.rejects(chercherCollegues('a', 'c1'), { status: 400 });
  });
});
