import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { construireLienTicket, estRaccourciCopie } from '../../../client/src/utils/lienTicket.js';

describe('VIGIE-51 : lien stable du ticket', () => {
  it('construit une URL absolue sans les paramètres du navigateur', () => {
    assert.equal(
      construireLienTicket('https://vigie.example/', '665a1f0c2b7e4a0000000001'),
      'https://vigie.example/tickets/665a1f0c2b7e4a0000000001',
    );
  });
  it('encode un identifiant sans introduire de query string', () => {
    assert.equal(
      construireLienTicket('http://localhost:5173', 'a?b#c'),
      'http://localhost:5173/tickets/a%3Fb%23c',
    );
  });
});

describe('VIGIE-51 : raccourci clavier', () => {
  const evenement = (options = {}) => ({
    key: 'L',
    code: 'KeyL',
    altKey: true,
    shiftKey: true,
    ctrlKey: false,
    metaKey: false,
    repeat: false,
    target: { isContentEditable: false, closest: () => null },
    ...options,
  });
  it('accepte Alt+Maj+L sur la fiche', () => {
    assert.equal(estRaccourciCopie(evenement()), true);
  });
  it('fonctionne avec Option + Maj + L sur Mac même si event.key vaut Ò', () => {
    assert.equal(estRaccourciCopie(evenement({ key: 'Ò', code: 'KeyL' })), true);
  });
  it('ignore une autre touche physique, même si event.key vaut l', () => {
    assert.equal(estRaccourciCopie(evenement({ key: 'l', code: 'KeyK' })), false);
  });
  it('ignore la saisie et les contenus éditables', () => {
    assert.equal(
      estRaccourciCopie(evenement({ target: { closest: () => ({ tagName: 'INPUT' }) } })),
      false,
    );
    assert.equal(estRaccourciCopie(evenement({ target: { isContentEditable: true } })), false);
  });
  it('ignore les autres combinaisons et les répétitions', () => {
    assert.equal(estRaccourciCopie(evenement({ ctrlKey: true })), false);
    assert.equal(estRaccourciCopie(evenement({ key: 'K', code: 'KeyK' })), false);
    assert.equal(estRaccourciCopie(evenement({ repeat: true })), false);
  });
});
