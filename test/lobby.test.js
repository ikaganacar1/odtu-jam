const assert = require('node:assert/strict');
const test = require('node:test');
const C = require('../shared/constants');
const Lobby = require('../server/lobby');
const useClock = require('../test-support/clock');

function setup(t, count = C.MIN_PLAYERS) {
  const clock = useClock(t);
  const events = [];
  const starts = [];
  const lobby = new Lobby({ emit: (event, data) => events.push({ event, data }) });
  lobby.onGameStart = (entries) => starts.push(entries);
  const sockets = Array.from({ length: count }, (_, i) => ({
    id: 'player-' + i,
    emit: (event) => events.push({ event, recipient: 'player-' + i }),
  }));
  for (const socket of sockets) lobby.addPlayer(socket, socket.id);
  const readyAll = () => sockets.forEach((socket) => lobby.setReady(socket.id, true));
  return { lobby, sockets, events, starts, readyAll, clock };
}

test('fewer than the minimum players cannot start even when everyone is ready', (t) => {
  const { starts, readyAll, clock } = setup(t, C.MIN_PLAYERS - 1);
  readyAll();
  clock.tick((C.START_DELAY + 5) * 1000);
  assert.equal(starts.length, 0);
});

test('every player must be ready before the countdown can start', (t) => {
  const { lobby, sockets, starts, clock } = setup(t);
  for (const socket of sockets.slice(0, -1)) lobby.setReady(socket.id, true);
  clock.tick((C.START_DELAY + 5) * 1000);
  assert.equal(starts.length, 0);
  lobby.setReady(sockets.at(-1).id, true);
  clock.tick(C.START_DELAY * 1000 - 1);
  assert.equal(starts.length, 0);
  clock.tick(1);
  assert.equal(starts.length, 1);
  assert.equal(starts[0].length, C.MIN_PLAYERS);
  clock.tick(10000);
  assert.equal(starts.length, 1);
});

test('withdrawing readiness cancels the countdown and a retry gets the full delay', (t) => {
  const { lobby, sockets, starts, readyAll, clock } = setup(t);
  readyAll();
  clock.tick(1000);
  lobby.setReady(sockets[0].id, false);
  clock.tick((C.START_DELAY + 5) * 1000);
  assert.equal(starts.length, 0);
  lobby.setReady(sockets[0].id, true);
  clock.tick(C.START_DELAY * 1000 - 1);
  assert.equal(starts.length, 0);
  clock.tick(1);
  assert.equal(starts.length, 1);
});

test('dropping below the minimum cancels a countdown until a replacement is ready', (t) => {
  const { lobby, sockets, starts, readyAll, clock } = setup(t);
  readyAll();
  clock.tick(1000);
  lobby.removePlayer(sockets[0].id);
  clock.tick((C.START_DELAY + 5) * 1000);
  assert.equal(starts.length, 0);
  lobby.addPlayer({ id: 'replacement', emit() {} }, 'Replacement');
  clock.tick((C.START_DELAY + 5) * 1000);
  assert.equal(starts.length, 0);
  lobby.setReady('replacement', true);
  clock.tick(C.START_DELAY * 1000);
  assert.equal(starts.length, 1);
  assert(!starts[0].some(([id]) => id === sockets[0].id));
});

test('a new player cancels a running countdown until that player is ready', (t) => {
  const { lobby, starts, readyAll, clock } = setup(t);
  readyAll();
  clock.tick(1000);
  lobby.addPlayer({ id: 'new-player', emit() {} }, 'New player');
  clock.tick((C.START_DELAY + 5) * 1000);
  assert.equal(starts.length, 0);
  lobby.setReady('new-player', true);
  clock.tick(C.START_DELAY * 1000);
  assert.equal(starts.length, 1);
  assert.equal(starts[0].length, C.MIN_PLAYERS + 1);
});

test('removing an unready player allows the remaining ready players to start', (t) => {
  const { lobby, sockets, starts, clock } = setup(t, C.MIN_PLAYERS + 1);
  for (const socket of sockets.slice(0, -1)) lobby.setReady(socket.id, true);
  clock.tick((C.START_DELAY + 5) * 1000);
  assert.equal(starts.length, 0);
  lobby.removePlayer(sockets.at(-1).id);
  clock.tick(C.START_DELAY * 1000);
  assert.equal(starts.length, 1);
});

test('joining twice preserves readiness and does not restart the countdown', (t) => {
  const { lobby, sockets, starts, readyAll, clock } = setup(t);
  readyAll();
  clock.tick(1000);
  assert.equal(lobby.addPlayer(sockets[0], 'Repeated join'), true);
  clock.tick((C.START_DELAY - 1) * 1000);
  assert.equal(starts.length, 1);
  assert.equal(starts[0].length, C.MIN_PLAYERS);
  assert.equal(starts[0][0][1].name, sockets[0].id);
});

test('a full lobby accepts an existing member joining again but rejects a new socket', (t) => {
  const { lobby, sockets, events } = setup(t, C.MAX_PLAYERS);
  assert.equal(lobby.addPlayer(sockets[0], 'Repeated join'), true);
  assert.equal(events.filter((e) => e.event === 'lobby:full').length, 0);
  assert.equal(lobby.addPlayer({ id: 'extra', emit: (event) => events.push({ event }) }, 'Extra'), false);
  assert.equal(events.filter((e) => e.event === 'lobby:full').length, 1);
  assert.equal(lobby.players.size, C.MAX_PLAYERS);
});
