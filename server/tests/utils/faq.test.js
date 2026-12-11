import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { filtrerFaq, GROUPES_FAQ, normaliserTexte } from '../../../client/src/contenu/faq.js';

const titres = (groupes) => groupes.map((groupe) => groupe.titre);
const nombreDeQuestions = (groupes) =>
  groupes.reduce((total, groupe) => total + groupe.questions.length, 0);

describe('contenu de la FAQ (page Aide)', () => {
  it('chaque groupe a des questions, et chaque question une réponse', () => {
    for (const groupe of GROUPES_FAQ) {
      assert.ok(groupe.questions.length > 0, groupe.titre);
      for (const { question, reponse } of groupe.questions) {
        assert.ok(question.trim().length > 0);
        assert.ok(reponse.length > 0 && reponse.every((p) => p.trim().length > 0), question);
      }
    }
  });

  it('les clés des groupes et les questions sont uniques (clés React)', () => {
    const cles = GROUPES_FAQ.map((groupe) => groupe.cle);
    assert.equal(new Set(cles).size, cles.length);
    const questions = GROUPES_FAQ.flatMap((groupe) => groupe.questions.map((q) => q.question));
    assert.equal(new Set(questions).size, questions.length);
  });

  it('couvre les services du catalogue', () => {
    const services = GROUPES_FAQ.map((groupe) => groupe.service).filter(Boolean);
    assert.deepEqual(services, ['VPN', 'Messagerie', 'ERP', 'Imprimante', 'Poste de travail']);
  });
});

describe('filtrerFaq', () => {
  it('sans saisie (ou espaces seuls), renvoie tout', () => {
    assert.equal(filtrerFaq(''), GROUPES_FAQ);
    assert.equal(filtrerFaq('   '), GROUPES_FAQ);
    assert.equal(filtrerFaq(undefined), GROUPES_FAQ);
  });

  it('ne tient compte ni des accents ni des majuscules', () => {
    assert.deepEqual(titres(filtrerFaq('IMPRIMANTE')), ['Imprimante']);
    // « ecran » sans accent trouve « écran » (question du poste, mais aussi réponse de l'ERP)
    assert.deepEqual(titres(filtrerFaq('ecran')), ['ERP', 'Poste de travail']);
    assert.deepEqual(titres(filtrerFaq('ÉCRAN noir')), ['Poste de travail']);
    assert.equal(normaliserTexte('Écran Noir'), 'ecran noir');
  });

  it('exige tous les mots saisis, dans la question ou la réponse', () => {
    const resultat = filtrerFaq('vpn coupe');
    assert.equal(nombreDeQuestions(resultat), 1);
    assert.equal(resultat[0].questions[0].question, 'Le VPN se coupe régulièrement');
    assert.equal(nombreDeQuestions(filtrerFaq('vpn zzzz')), 0);
  });

  it('cherche aussi dans la réponse', () => {
    assert.ok(nombreDeQuestions(filtrerFaq('toner')) >= 1);
  });

  it('un groupe sans résultat disparaît, un mot inconnu ne renvoie rien', () => {
    assert.deepEqual(filtrerFaq('introuvableabc'), []);
    assert.ok(filtrerFaq('vpn').every((groupe) => groupe.questions.length > 0));
  });

  it('ne modifie pas le contenu d’origine', () => {
    const avant = JSON.stringify(GROUPES_FAQ);
    filtrerFaq('vpn');
    assert.equal(JSON.stringify(GROUPES_FAQ), avant);
  });
});
