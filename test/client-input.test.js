const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const C = require('../shared/constants');
const Game = require('../server/game');

function client() {
  let now = 0, frame;
  const elements = new Map(), listeners = {}, socketListeners = {}, sent = [], timers = new Map();
  let nextTimer = 1;
  const ctx2d = new Proxy({ globalAlpha: 1, measureText: (s) => ({ width: String(s).length * 8 }),
    createRadialGradient: () => ({ addColorStop() {} }) }, {
    get: (target, key) => key in target ? target[key] : () => {},
  });
  function element() {
    return { value: '', style: {}, classList: { toggle() {}, add() {}, remove() {} },
      children: [], addEventListener(event, cb) { this[event] = cb; }, getContext: () => ctx2d,
      appendChild(child) { this.children.push(child); child.parentNode = this; },
      removeChild(child) { this.children.splice(this.children.indexOf(child), 1); } };
  }
  const socket = { id: 'me', connected: false,
    on(event, cb) { (socketListeners[event] ||= []).push(cb); },
    emit(event, data) { sent.push({ event, data }); },
  };
  const context = {
    document: { getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
      querySelectorAll: () => [], addEventListener() {}, documentElement: {}, createElement: element },
    navigator: { maxTouchPoints: 0 }, localStorage: { getItem: () => '', setItem() {} },
    location: { pathname: '/' }, innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    performance: { now: () => now }, console: { log() {}, error() {} },
    addEventListener: (event, cb) => { listeners[event] = cb; },
    requestAnimationFrame: (cb) => { frame = cb; },
    setInterval() {}, setTimeout(cb) { const id = nextTimer++; timers.set(id, cb); return id; },
    clearTimeout(id) { timers.delete(id); }, io: () => socket,
  };
  context.window = context;
  vm.createContext(context);
  for (const file of ['shared/constants.js', 'shared/movement.js', 'client/network/socket.js',
    'client/network/motion.js', 'client/main.js', 'client/feel.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context, { filename: file });
  }
  function fire(event, data) {
    if (event === 'connect') socket.connected = true;
    if (event === 'disconnect') socket.connected = false;
    for (const cb of socketListeners[event] || []) cb(data);
  }
  fire('connect');
  const game = new Game({ emit() {} }, [['me', { name: 'Me' }], ['other', { name: 'Other' }]], () => {});
  game.muds = []; game.bushes = []; game.players.get('me').x = 0; game.players.get('me').y = 0;
  const snapshot = game.getFullState(1000000);
  fire('game:start', snapshot);
  return { context, socket, sent, timers, fire, snapshot,
    at(t) { now = t; },
    frame(t) { now = t; frame(t); },
    key(type, key) { listeners[type]({ key, repeat: false, target: { tagName: 'BODY' }, preventDefault() {} }); },
    blur() { listeners.blur(); },
  };
}

test('browser input sends intent immediately and predicts before a server snapshot', () => {
  const c = client();
  c.sent.length = 0;
  c.key('keydown', 'd');
  assert.equal(c.sent[0].event, 'input');
  assert.equal(c.sent[0].data.intent.moving, true);
  c.frame(16);
  assert(c.context.renderPos.me.x > 0);
  assert.equal(c.context.cam.x, c.context.renderPos.me.x);
});

test('releasing a key preserves the held duration and sends a stop immediately', () => {
  const c = client();
  c.key('keydown', 'd'); c.frame(16); c.at(17); c.key('keyup', 'd');
  const stop = c.sent.at(-1);
  assert.equal(stop.data.intent.moving, false);
  assert(stop.data.commands.some(command => command.moving));
  const x = c.context.motion.local.x;
  assert(x > 0);
  c.frame(34);
  assert(c.context.motion.local.x > x, "release retains the short deceleration curve");
  assert(c.context.motion.local.vx < C.PLAYER_SPEED);
});

test('dash is sent after the current movement intent and never buffered while disconnected', () => {
  const c = client();
  c.key('keydown', 'd'); c.sent.length = 0; c.key('keydown', 'q');
  assert.deepEqual(c.sent.map(e => e.event), ['input', 'dash']);
  assert.equal(c.sent[0].data.intent.angle, 0);
  c.fire('disconnect'); c.sent.length = 0;
  c.key('keydown', 'q'); c.key('keydown', 'd'); c.frame(50);
  assert.equal(c.sent.length, 0);
  assert.equal(c.context.motion.pending.length, 0);
});

test('blur sends stop and a reconnect rejoins once with empty motion history', () => {
  const c = client();
  c.key('keydown', 'd'); c.frame(34); c.blur();
  assert.equal(c.sent.at(-1).data.intent.moving, false);
  c.fire('disconnect'); c.sent.length = 0; c.fire('connect');
  assert.deepEqual(c.sent.map(e => e.event), ['join']);
  assert.equal(c.context.mode, 'lobby');
  assert.equal(c.context.motion.pending.length, 0);
});

test('ending a round stops input and a reconnect cancels the old result timer', () => {
  const c = client();
  c.fire('game:end', { reason: 'timeout', mode: 'ffa', winnerIds: [], scores: [], stats: [] });
  assert(c.timers.size >= 2);
  const resultTimer = c.context.resultTimer, backTimer = c.context.backTimer;
  c.sent.length = 0; c.key('keydown', 'd'); c.frame(16);
  assert.equal(c.sent.length, 0);
  c.fire('disconnect'); c.fire('connect');
  assert(!c.timers.has(resultTimer));
  assert(!c.timers.has(backTimer));
  assert.equal(c.context.mode, 'lobby');
});

test('a server without prediction metadata keeps using legacy movement input', () => {
  const c = client();
  const old = { ...c.snapshot };
  delete old.roundId; delete old.serverTime;
  c.fire('game:start', old);
  c.sent.length = 0; c.key('keydown', 'd'); c.frame(16);
  assert.equal(c.context.motion.roundId, null);
  assert.equal(c.sent[0].event, 'input');
  assert.equal(c.sent[0].data.angle, 0);
  assert.equal(c.sent[0].data.moving, true);
});


test('rejoining after a round end restores movement and cancels old result timers', () => {
  const c = client();
  c.fire('game:end', { reason: 'timeout', mode: 'ffa', winnerIds: [], scores: [], stats: [] });
  const timer = c.context.resultTimer;
  c.fire('game:rejoin', c.snapshot);
  assert.equal(c.context.roundEnded, false);
  assert(!c.timers.has(timer));
  c.sent.length = 0;
  c.key('keydown', 'd');
  assert.equal(c.sent[0].event, 'input');
});


test('actions carry the sequence of the movement flushed just before them', () => {
  const c = client();
  c.key('keydown', 'd'); c.frame(34); c.sent.length = 0;
  c.key('keydown', ' ');
  assert.deepEqual(c.sent.map(e => e.event), ['input', 'action']);
  assert.equal(c.sent[1].data.inputSeq, c.context.motion.seq);
  assert(c.sent[1].data.inputSeq > 0);
});

for (const hiddenBy of ['bush', 'ghost']) {
  test(hiddenBy + ' hides other-player trails, dust and flying mushrooms', () => {
    const c = client(), ctx = c.context;
    const s = structuredClone(c.snapshot);
    Object.assign(s.players.other, { x: 500, y: 0, side: 1, bush: hiddenBy === 'bush',
      carrying: hiddenBy === 'ghost' ? 'ghost' : 'speed',
      effects: hiddenBy === 'ghost' ? { ghost: true } : { speed: true } });
    s.players.me.side = 0;
    c.fire('game:start', s);
    ctx.renderPos = { me: { x: 0, y: 0 }, other: { x: 500, y: 0 } };
    assert.equal(ctx.playerFxVisible('other'), false);
    ctx.particles = []; ctx.vel = { other: { x: 260, y: 0 } };
    ctx.lastPos = { me: { x: 0, y: 0 }, other: { x: 474, y: 0 } };
    ctx.afterimgs = { other: [{ x: 500, y: 0, life: .25 }] };
    ctx.updateFeel(100, .12);
    assert.equal(ctx.particles.length, 0);
    let draws = 0; ctx.ctx.arc = () => draws++;
    ctx.drawAfterimages(); assert.equal(draws, 0);
    ctx.flyMushroom(s.players.other.carrying, { x: 500, y: 0 }, 'other');
    ctx.drawMushroom = () => draws++;
    ctx.drawFlyers(100); assert.equal(draws, 0);
    s.players.other.bush = false; s.players.other.effects = {};
    assert.equal(ctx.playerFxVisible('other'), true);
  });
}

test('dropping an item cancels its unfinished pickup animation', () => {
  const c = client(), ctx = c.context;
  c.fire('game:event', { kind: 'pickup', by: 'me', type: 'speed', x: 0, y: 0 });
  assert.equal(ctx.flyers.length, 1);
  const carrying = structuredClone(c.snapshot);
  carrying.serverTime += 50; carrying.players.me.carrying = 'speed'; carrying.players.me.effects = { speed: true };
  c.fire('game:state', carrying); ctx.drawFlyers(100);
  assert.equal(ctx.flyers.length, 1);
  const dropped = structuredClone(carrying);
  dropped.serverTime += 201; dropped.players.me.carrying = null; dropped.players.me.effects = {};
  c.fire('game:state', dropped); ctx.drawFlyers(201);
  assert.equal(ctx.flyers.length, 0); assert.equal(ctx.flyingTo.me, 0);
});


test('an admin kick keeps its explanation after the forced disconnect', () => {
  const c = client();
  c.fire('lobby:kicked');
  const message = c.context.document.getElementById('lobbyMsg').textContent;
  c.fire('disconnect');
  assert.equal(c.context.document.getElementById('lobbyMsg').textContent, message);
  assert.equal(c.context.document.getElementById('readyBtn').disabled, true);
  assert.equal(c.context.mode, 'lobby');
});

test('a movement backlog is sent in chunks the server accepts', () => {
  const c = client();
  const m = c.context.motion;
  // e.g. the send interval was starved while frames kept predicting
  const backlog = Array.from({ length: 40 }, (_, i) => ({ seq: m.seq + i + 1, angle: 0, moving: true }));
  m.seq += 40; m.pending.push(...backlog); m.unsent.push(...backlog);
  c.sent.length = 0;
  c.context.sendMovement(true);
  const inputs = c.sent.filter((e) => e.event === 'input');
  assert.equal(inputs.length, 2);
  for (const e of inputs) assert.ok(e.data.commands.length <= 32, 'chunk of ' + e.data.commands.length);
  const seqs = inputs.flatMap((e) => e.data.commands.map((x) => x.seq));
  assert.ok(seqs.length >= 40);
  for (let i = 1; i < seqs.length; i++) assert.ok(seqs[i] > seqs[i - 1], 'commands stay in order');
  // and the server accepts both messages
  const g = new Game({ emit() {} }, [['me', { name: 'Me' }], ['other', { name: 'Other' }]], () => {});
  for (const e of inputs) g.handleInput('me', Object.assign({}, e.data, { roundId: g.roundId }));
  assert.equal(g.players.get('me').receivedInputSeq, seqs[seqs.length - 1]);
});
