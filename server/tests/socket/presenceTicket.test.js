import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.MONGODB_URI ??= 'mongodb://localhost:27017/vigie-test';
process.env.JWT_SECRET ??= 'secret-de-test';

const { diffuserPresence, personnesPresentes } = await import('../../src/socket/presenceTicket.js');

const TICKET = '665a1f0c2b7e4a00000000aa';
function situation() {
  const room = new Set();
  const sockets = new Map();
  const io = { sockets: { adapter: { rooms: new Map([[`ticket:${TICKET}`, room]]) }, sockets } };
  const ajouter = (socketId, utilisateur) => {
    const recus = [];
    const socket = { data: { utilisateur }, emit: (nom, contenu) => recus.push({ nom, contenu }) };
    sockets.set(socketId, socket);
    room.add(socketId);
    return recus;
  };
  return { io, room, sockets, ajouter };
}
const technicien = { id: 'a', prenom: 'Léa', nom: 'Martin', role: 'GESTIONNAIRE' };
const collegue = { id: 'b', prenom: 'Samir', nom: 'Ali', role: 'ADMIN' };
const client = { id: 'c', prenom: 'Alice', nom: 'Client', role: 'CLIENT' };

describe('VIGIE-17 : présence éphémère sur les rooms', () => {
  it('ne retient que le support, sans compter deux fois une personne multi-onglets', () => {
    const { io, ajouter } = situation();
    ajouter('onglet-1', technicien);
    ajouter('onglet-2', technicien);
    ajouter('onglet-3', collegue);
    ajouter('onglet-4', client);
    assert.deepEqual(
      personnesPresentes(io, TICKET).map((p) => p.id),
      ['a', 'b'],
    );
  });

  it('notifie seulement les techniciens, jamais les clients de la room', () => {
    const { io, ajouter } = situation();
    const a = ajouter('a-1', technicien);
    const b = ajouter('b-1', collegue);
    const c = ajouter('c-1', client);
    diffuserPresence(io, TICKET);
    assert.equal(a.length, 1);
    assert.equal(b.length, 1);
    assert.equal(c.length, 0);
    assert.equal(a[0].nom, 'ticket:presence');
    assert.equal(a[0].contenu.ticketId, TICKET);
    assert.equal(a[0].contenu.personnes.length, 2);
  });

  it('met à jour la liste après départ et déconnexion (room supprimée)', () => {
    const { io, room, sockets, ajouter } = situation();
    const a = ajouter('a-1', technicien);
    ajouter('b-1', collegue);
    room.delete('b-1');
    sockets.delete('b-1');
    diffuserPresence(io, TICKET);
    assert.deepEqual(
      a.at(-1).contenu.personnes.map((p) => p.id),
      ['a'],
    );
    room.delete('a-1');
    assert.deepEqual(personnesPresentes(io, TICKET), []);
  });
});
