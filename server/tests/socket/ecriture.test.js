import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const { relayerEcriture, roomEcriture } = await import('../../src/socket/ecriture.js');

const TICKET_ID = '665a1f0c2b7e4a00000000aa';
const ROOM = `ticket:${TICKET_ID}`;
const ROOM_INTERNE = `ticket:${TICKET_ID}:interne`;

// Simule un socket : ses rooms, et ce qu'il émet vers une room (socket.to(room).emit)
function fauxSocket(role, rooms = [ROOM]) {
  const emis = [];
  return {
    data: { utilisateur: { id: 'u1', role } },
    rooms: new Set(rooms),
    emis,
    to: (room) => ({ emit: (evenement, donnees) => emis.push({ room, evenement, donnees }) }),
  };
}

describe('roomEcriture : où relayer « en train d’écrire… » (VIGIE-13)', () => {
  it('relaie dans la room du ticket quand le socket l’a rejointe', () => {
    assert.equal(roomEcriture(fauxSocket('CLIENT'), { ticketId: TICKET_ID }), ROOM);
    assert.equal(roomEcriture(fauxSocket('GESTIONNAIRE'), { ticketId: TICKET_ID }), ROOM);
  });

  it('ne relaie rien pour un ticket non rejoint (donc non visible) ou un identifiant invalide', () => {
    assert.equal(roomEcriture(fauxSocket('CLIENT', []), { ticketId: TICKET_ID }), null);
    assert.equal(roomEcriture(fauxSocket('CLIENT'), { ticketId: 'pas-un-id' }), null);
    assert.equal(roomEcriture(fauxSocket('CLIENT'), { ticketId: { $ne: null } }), null);
    assert.equal(roomEcriture(fauxSocket('CLIENT'), undefined), null);
  });

  it('le LECTEUR n’écrit pas de commentaire : rien n’est relayé', () => {
    const lecteur = fauxSocket('LECTEUR', [ROOM, ROOM_INTERNE]);
    assert.equal(roomEcriture(lecteur, { ticketId: TICKET_ID }), null);
  });

  it('une note interne en cours ne part que dans la room interne, jamais chez un client', () => {
    const gestionnaire = fauxSocket('GESTIONNAIRE', [ROOM, ROOM_INTERNE]);
    assert.equal(roomEcriture(gestionnaire, { ticketId: TICKET_ID, interne: true }), ROOM_INTERNE);
    // Un client qui prétend écrire une note interne n'est relayé nulle part
    const client = fauxSocket('CLIENT', [ROOM, ROOM_INTERNE]);
    assert.equal(roomEcriture(client, { ticketId: TICKET_ID, interne: true }), null);
  });
});

describe('relayerEcriture', () => {
  const charger = async () => ({ prenom: 'Mamadou', nom: 'Koné' });

  it('relaie aux autres avec l’auteur ajouté par le serveur, jamais celui envoyé par le client', async () => {
    const socket = fauxSocket('GESTIONNAIRE');
    const relaye = await relayerEcriture(
      socket,
      'ecriture:debut',
      { ticketId: TICKET_ID, auteur: { _id: 'quelqu-un-d-autre' } },
      charger,
    );
    assert.equal(relaye, true);
    assert.deepEqual(socket.emis, [
      {
        room: ROOM,
        evenement: 'ecriture:debut',
        donnees: { ticketId: TICKET_ID, auteur: { _id: 'u1', prenom: 'Mamadou', nom: 'Koné' } },
      },
    ]);
  });

  it('lit le nom une seule fois par connexion', async () => {
    const socket = fauxSocket('CLIENT');
    let lectures = 0;
    const compter = async () => {
      lectures += 1;
      return { prenom: 'Awa', nom: 'Diallo' };
    };
    await relayerEcriture(socket, 'ecriture:debut', { ticketId: TICKET_ID }, compter);
    await relayerEcriture(socket, 'ecriture:fin', { ticketId: TICKET_ID }, compter);
    assert.equal(lectures, 1);
    assert.equal(socket.emis.length, 2);
  });

  it('refuse un autre événement ou un ticket non rejoint, sans rien émettre', async () => {
    const socket = fauxSocket('CLIENT');
    assert.equal(
      await relayerEcriture(socket, 'commentaire:cree', { ticketId: TICKET_ID }, charger),
      false,
    );
    const ailleurs = fauxSocket('CLIENT', []);
    assert.equal(
      await relayerEcriture(ailleurs, 'ecriture:debut', { ticketId: TICKET_ID }, charger),
      false,
    );
    assert.equal(socket.emis.length + ailleurs.emis.length, 0);
  });
});
