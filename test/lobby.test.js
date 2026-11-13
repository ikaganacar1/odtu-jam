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

test('team mode is the default; picked teams are kept and auto players balance', (t) => {
  const { lobby, sockets, starts, readyAll, clock } = setup(t, 4);
  assert.equal(lobby.mode, 'teams');
  lobby.setTeam(sockets[0].id, 1);
  lobby.setTeam(sockets[1].id, 1);
  readyAll();
  clock.tick(C.START_DELAY * 1000);
  const teams = Object.fromEntries(starts[0].map(([id, d]) => [id, d.team]));
  assert.equal(teams[sockets[0].id], 1);
  assert.equal(teams[sockets[1].id], 1);
  assert.equal(teams[sockets[2].id], 0);
  assert.equal(teams[sockets[3].id], 0);
});

test('a team mode round needs both teams filled', (t) => {
  const { lobby, sockets, starts, readyAll, clock } = setup(t, 2);
  lobby.setTeam(sockets[0].id, 0);
  lobby.setTeam(sockets[1].id, 0);
  readyAll();
  clock.tick((C.START_DELAY + 2) * 1000);
  assert.equal(starts.length, 0);
  lobby.setTeam(sockets[1].id, null);
  lobby.setReady(sockets[1].id, true);
  clock.tick(C.START_DELAY * 1000);
  assert.equal(starts.length, 1);
});

test('spectators do not play, need no ready and are passed separately', (t) => {
  const clock = useClock(t);
  const lobby = new Lobby({ emit() {} });
  let started = null;
  lobby.onGameStart = (entries, mode, spectators) => { started = { entries, spectators }; };
  for (const id of ['a', 'b', 'c']) lobby.addPlayer({ id, emit() {} }, id);
  lobby.setSpectator('c', true);
  lobby.setReady('a', true);
  lobby.setReady('b', true);
  clock.tick(C.START_DELAY * 1000);
  assert.deepEqual(started.entries.map(([id]) => id), ['a', 'b']);
  assert.deepEqual(started.spectators, ['c']);
});

test('only players named like an admin can kick or move others to spectators', (t) => {
  useClock(t);
  const events = [];
  const lobby = new Lobby({ emit: (event, data) => events.push({ event, data }) });
  lobby.addPlayer({ id: 'admin', emit() {} }, 'İka');
  lobby.addPlayer({ id: 'a', emit() {} }, 'Ali');
  lobby.addPlayer({ id: 'b', emit() {} }, 'Banu');
  assert.equal(C.isAdminName('ika'), true);
  assert.equal(C.isAdminName(' IKA2 '), true);
  assert.equal(C.isAdminName('ika3'), false);
  // an admin name alone isn't enough: the password is required
  assert.equal(lobby.kick('admin', 'b'), false);
  assert.equal(lobby.login('admin', 'yanlis', 'mandalina'), false);
  assert.equal(lobby.login('a', 'mandalina', 'mandalina'), false, 'non-admin names cannot log in');
  assert.equal(lobby.login('admin', 'mandalina', 'mandalina'), true);
  // a normal player can't moderate
  assert.equal(lobby.kick('a', 'b'), false);
  assert.equal(lobby.adminSetSpectator('a', 'b', true), false);
  assert.ok(lobby.players.has('b'));
  // the admin can
  assert.equal(lobby.adminSetSpectator('admin', 'b', true), true);
  assert.equal(lobby.players.get('b').spectator, true);
  assert.equal(lobby.adminSetSpectator('admin', 'b', false), true);
  assert.equal(lobby.players.get('b').spectator, false);
  assert.equal(lobby.kick('admin', 'admin'), false, 'cannot kick yourself');
  assert.equal(lobby.kick('admin', 'b'), true);
  assert.equal(lobby.players.has('b'), false);
  const last = events.filter((e) => e.event === 'lobby:update').at(-1).data;
  assert.equal(last.players.find((p) => p.id === 'admin').admin, true);
  assert.equal(last.players.find((p) => p.id === 'a').admin, false);
  // renaming away from an admin name drops the rights
  lobby.setName('admin', 'Normal');
  assert.equal(lobby.isAdmin('admin'), false);
});

test('only a logged-in admin can change round settings; values are clamped', (t) => {
  useClock(t);
  const lobby = new Lobby({ emit() {} });
  let started = null;
  lobby.onGameStart = (entries, mode, spectators, settings) => { started = settings; };
  lobby.addPlayer({ id: 'admin', emit() {} }, 'ika');
  lobby.addPlayer({ id: 'a', emit() {} }, 'Ali');
  assert.equal(lobby.setSetting('admin', 'duration', 300), false, 'not logged in yet');
  lobby.login('admin', 'pw', 'pw');
  assert.equal(lobby.setSetting('a', 'duration', 300), false);
  assert.equal(lobby.setSetting('admin', 'duration', 300), true);
  assert.equal(lobby.setSetting('admin', 'winCount', 999), true);
  assert.equal(lobby.settings.winCount, 15, 'clamped to max');
  assert.equal(lobby.setSetting('admin', 'nope', 1), false);
  lobby.setSetting('admin', '__reset__');
  assert.deepEqual(lobby.settings, C.defaultSettings());
  lobby.setSetting('admin', 'duration', 240);
  lobby.setReady('admin', true);
  lobby.setReady('a', true);
});

test('lobby profiles are sanitised (wins never above games)', (t) => {
  useClock(t);
  const lobby = new Lobby({ emit() {} });
  lobby.addPlayer({ id: 'a', emit() {} }, 'A', null, { games: 3.7, wins: 99 });
  assert.deepEqual(lobby.players.get('a').profile, { games: 3, wins: 3 });
  lobby.setProfile('a', { games: -5, wins: 'x' });
  assert.deepEqual(lobby.players.get('a').profile, { games: 0, wins: 0 });
});
