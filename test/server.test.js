const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createRequire } = require('node:module');
const net = require('node:net');
const path = require('node:path');
const test = require('node:test');
const C = require('../shared/constants');
const Lobby = require('../server/lobby');

// Reuse Socket.IO's bundled client; no extra test dependencies are needed.
const socketRequire = createRequire(require.resolve('socket.io'));
const engineRequire = createRequire(socketRequire.resolve('engine.io'));
global.WebSocket ||= engineRequire('ws');
const io = require(path.join(path.dirname(require.resolve('socket.io')), '..', 'client-dist', 'socket.io.js'));
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function waitFor(socket, event, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error('Timed out waiting for ' + event));
    }, 7000);
    function handler(data) {
      if (!predicate(data)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(data);
    }
    socket.on(event, handler);
  });
}

async function startServer(t, { basePath = '' } = {}) {
  const probe = net.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));

  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(port), APP_BASE_PATH: basePath },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const clients = [];
  let output = '';
  child.stdout.on('data', (data) => { output += data; });
  child.stderr.on('data', (data) => { output += data; });
  t.after(async () => {
    for (const socket of clients) socket.disconnect();
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  });
  for (let i = 0; i < 100 && !output.includes('Server running'); i++) {
    assert.equal(child.exitCode, null, output);
    await delay(30);
  }
  assert.match(output, /Server running/);

  return {
    child,
    url: 'http://127.0.0.1:' + port,
    async connect(name) {
      const socket = io(this.url, {
        transports: ['websocket'], path: basePath + '/socket.io', reconnection: false, forceNew: true,
      });
      clients.push(socket);
      await waitFor(socket, 'connect');
      if (name !== undefined) {
        const joined = waitFor(socket, 'lobby:update', (s) => s.players.some((p) => p.id === socket.id));
        socket.emit('join', { name });
        await joined;
      }
      return socket;
    },
  };
}

test('malformed lobby messages leave the server alive and player state unchanged', async (t) => {
  const server = await startServer(t);
  const socket = await server.connect();
  for (const event of ['join', 'name:update', 'ready']) {
    for (const payload of [null, [], 42, 'invalid', { name: { toString: null } }]) {
      socket.emit(event, payload);
    }
  }
  const joined = waitFor(socket, 'lobby:update');
  socket.emit('join'); // The default anonymous join remains supported.
  assert.equal((await joined).players[0].name, 'Player');

  for (const name of [null, 42, [], {}, { toString: null }]) socket.emit('name:update', { name });
  for (const ready of ['false', 'true', 1, {}, null]) socket.emit('ready', { ready });
  const renamed = waitFor(socket, 'lobby:update', (s) => s.players[0].name === 'Alive');
  socket.emit('name:update', { name: '  Alive  ' });
  assert.equal((await renamed).players[0].ready, false);

  const ready = waitFor(socket, 'lobby:update', (s) => s.players[0].ready);
  socket.emit('ready', { ready: true });
  await ready;
  const unready = waitFor(socket, 'lobby:update', (s) => !s.players[0].ready);
  socket.emit('ready', { ready: false });
  await unready;
  const trimmed = waitFor(socket, 'lobby:update', (s) => s.players[0].name.length === C.NAME_MAX_LENGTH);
  socket.emit('name:update', { name: 'x'.repeat(C.NAME_MAX_LENGTH + 10) });
  await trimmed;
  const page = await fetch(server.url);
  assert.equal(page.status, 200);
  const scripts = [...(await page.text()).matchAll(/<script[^>]+src="([^"]+)"/g)].map(match => match[1]);
  assert(scripts.some(src => src.startsWith('shared/movement.js')));
  assert(scripts.some(src => src.startsWith('network/motion.js')));
  for (const src of scripts) {
    const asset = await fetch(server.url + '/' + src);
    assert.equal(asset.status, 200, src);
    assert.match(asset.headers.get('content-type'), /javascript/);
  }
  assert.equal(server.child.exitCode, null);
});

test('disconnecting during a round does not start another round and the next round still works', async (t) => {
  const server = await startServer(t);
  const players = [];
  for (let i = 0; i < 4; i++) players.push(await server.connect('Player ' + i));
  const a = players[0];
  let starts = 0;
  let ends = 0;
  a.on('game:start', () => { starts++; });
  a.on('game:end', () => { ends++; });
  const started = waitFor(a, 'game:start');
  for (const socket of players) socket.emit('ready', { ready: true });
  await started;

  // Invalid input must not move a stationary player or stop a moving player.
  for (const input of [null, [], { angle: '0', moving: true }, { angle: 0, moving: 'true' }]) {
    a.emit('input', input);
  }
  assert.equal((await waitFor(a, 'game:state')).players[a.id].moving, false);
  const moving = waitFor(a, 'game:state', (s) => s.players[a.id].moving);
  a.emit('input', { angle: 0, moving: true });
  await moving;
  a.emit('input', { angle: null, moving: false });
  assert.equal((await waitFor(a, 'game:state')).players[a.id].moving, true);
  const stopped = waitFor(a, 'game:state', (s) => !s.players[a.id].moving);
  a.emit('input', { angle: 0, moving: false });
  await stopped;

  let newCountdowns = 0;
  const count = (data) => { if (data.seconds > 0) newCountdowns++; };
  a.on('lobby:countdown', count);
  const threePlayers = waitFor(a, 'game:state', (s) => Object.keys(s.players).length === 3);
  players[3].disconnect();
  await threePlayers;
  await delay(C.START_DELAY * 1000 + 300);
  assert.equal(starts, 1);
  assert.equal(newCountdowns, 0);
  a.off('lobby:countdown', count);
  assert.equal(Object.keys((await waitFor(a, 'game:state')).players).length, 3);

  const twoPlayers = waitFor(a, 'game:state', (s) => Object.keys(s.players).length === 2);
  players[2].disconnect();
  await twoPlayers;
  const ended = waitFor(a, 'game:end');
  const reset = waitFor(a, 'lobby:update', (s) => s.players.length === 1 && !s.players[0].ready);
  players[1].disconnect();
  assert.equal((await ended).reason, 'abandoned');
  await reset;
  assert.equal(ends, 1);

  const b = await server.connect('New player');
  const nextRound = waitFor(a, 'game:start');
  a.emit('ready', { ready: true });
  b.emit('ready', { ready: true });
  assert.equal(Object.keys((await nextRound).players).length, 2);
  assert.equal(starts, 2);
  assert.equal(ends, 1);
});

test('a round activation cancels countdowns and suppresses lobby restarts', (t) => {
  const lobby = new Lobby({ emit() {} });
  t.after(() => lobby.cancelCountdown());
  lobby.addPlayer({ id: 'a', emit() {} }, 'A');
  lobby.addPlayer({ id: 'b', emit() {} }, 'B');
  lobby.addPlayer({ id: 'c', emit() {} }, 'C');
  for (const id of ['a', 'b', 'c']) lobby.setReady(id, true);
  assert.notEqual(lobby.countdownTimer, null);
  lobby.setGameActive(true);
  assert.equal(lobby.countdownTimer, null);
  lobby.removePlayer('c');
  lobby.startCountdown();
  assert.equal(lobby.countdownTimer, null);
  lobby.setGameActive(false);
  lobby.resetReady();
  assert([...lobby.players.values()].every((p) => !p.ready));
  lobby.setReady('a', true);
  assert.equal(lobby.countdownTimer, null);
  lobby.setReady('b', true);
  assert.notEqual(lobby.countdownTimer, null);
});

test('prediction batches are acknowledged over Socket.IO and stale rounds cannot move players', async (t) => {
  const server = await startServer(t);
  const a = await server.connect('Predicted player');
  const b = await server.connect('Other player');
  const start = waitFor(a, 'game:start');
  a.emit('ready', { ready: true }); b.emit('ready', { ready: true });
  const initial = await start;
  assert.equal(typeof initial.roundId, 'string');
  assert(Number.isFinite(initial.serverTime));
  let spectatorEvents = 0;
  a.on('game:spectate', () => spectatorEvents++);
  a.emit('join', { name: 'Repeated join' });
  const batch = { roundId: initial.roundId, intent: { angle: 0, moving: true },
    commands: [1, 2, 3].map(seq => ({ seq, angle: 0, moving: true })) };
  const acknowledged = waitFor(a, 'game:state', s => s.players[a.id].inputSeq === 3);
  a.emit('input', batch);
  const applied = await acknowledged;
  assert.equal(spectatorEvents, 0);
  assert.equal(applied.players[a.id].name, initial.players[a.id].name);
  assert(applied.serverTime > initial.serverTime);
  assert(applied.players[a.id].x > initial.players[a.id].x);
  const unchanged = waitFor(a, 'game:state', s => s.serverTime > applied.serverTime);
  a.emit('input', batch); // Retrying the same sequence must not apply it twice.
  a.emit('input', { ...batch, roundId: 'previous-round', commands: [{ seq: 4, angle: Math.PI, moving: true }] });
  a.emit('input', { ...batch, commands: [null] });
  a.emit('input', { ...batch, commands: [{ seq: 4, angle: 0, moving: 'true' }] });
  a.emit('dash', { roundId: 'previous-round' });
  a.emit('action', { roundId: 'previous-round' });
  const next = await unchanged;
  assert.equal(next.players[a.id].inputSeq, 3);
  assert.equal(next.players[a.id].x, applied.players[a.id].x);
  assert.equal(next.players[a.id].dashing, false);
  const dashed = waitFor(a, 'game:state', s => s.players[a.id].dashing);
  a.emit('input', { roundId: initial.roundId, commands: [], intent: { angle: Math.PI / 2, moving: true } });
  a.emit('dash', { roundId: initial.roundId });
  assert.equal((await dashed).players[a.id].dashAngle, Math.PI / 2);
  assert.equal(server.child.exitCode, null);
});


test('nested base paths serve the game and accept Socket.IO connections', async (t) => {
  const server = await startServer(t, { basePath: '/games/jam' });
  assert.equal((await fetch(server.url + '/')).status, 404);
  const page = await fetch(server.url + '/games/jam/');
  assert.equal(page.status, 200);
  const scripts = [...(await page.text()).matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => m[1]);
  for (const src of scripts) assert.equal((await fetch(server.url + '/games/jam/' + src)).status, 200, src);
  const socket = await server.connect('Subpath player');
  assert.equal(socket.connected, true);
});
