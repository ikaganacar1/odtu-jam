const assert = require('node:assert/strict');
const test = require('node:test');
const C = require('../shared/constants');
const Movement = require('../shared/movement');
const MotionClient = require('../client/network/motion');
const Game = require('../server/game');

const epoch = 1000000;
const right = { angle: 0, moving: true };
const stop = { angle: 0, moving: false };
const world = { mapRadius: 10000, muds: [] };
function player(extra = {}) {
  return { x: 0, y: 0, angle: 0, moving: false, facing: Math.PI / 2,
    carrying: null, stunUntil: 0, dashUntil: 0, dashAngle: 0, inputSeq: 0, ...extra };
}
function snapshot(time = 0, p = player(), roundId = 'round') {
  return { ...world, roundId, serverTime: epoch + time, players: { me: p } };
}
function game() {
  const g = new Game({ emit() {} }, [['me', { name: 'Me' }], ['other', { name: 'Other' }]], () => {});
  g.players.set('me', { ...g.players.get('me'), x: 0, y: 0 });
  g.muds = []; g.bushes = [];
  g.endsAt = epoch + 100000; g.nextSpawnAt = Infinity; g.nextHotAt = Infinity;
  return g;
}
function packet(g, commands, intent = right) { return { roundId: g.roundId, commands, intent }; }
function close(actual, expected, epsilon = 1e-6) { assert(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`); }

test('shared movement preserves speed, mud, reverse, stun, dash and map boundaries', () => {
  const p = player();
  Movement.step(p, right, 0.1, epoch, world);
  close(p.x, C.PLAYER_SPEED * 0.1);
  const muddy = player({ carrying: 'speed' });
  Movement.step(muddy, right, 0.1, epoch, { ...world, muds: [{ x: 0, y: 0, r: 100 }] });
  close(muddy.x, C.PLAYER_SPEED * C.SPEED_MULT * C.MUD_MULT * 0.1);
  const reverse = player({ carrying: 'reverse' });
  Movement.step(reverse, right, 0.1, epoch, world);
  close(reverse.x, -C.PLAYER_SPEED * 0.1);
  const stunned = player({ stunUntil: epoch + 100 });
  Movement.step(stunned, right, 0.1, epoch, world);
  close(stunned.x, 0);
  const dash = player({ dashUntil: epoch + 100, dashAngle: Math.PI / 2 });
  Movement.step(dash, right, 0.05, epoch, world);
  close(dash.y, C.DASH_SPEED * 0.05);
  const edge = player({ x: 75 });
  Movement.step(edge, right, 1, epoch, { mapRadius: 100, muds: [] });
  close(Math.hypot(edge.x, edge.y), 100 - C.PLAYER_RADIUS);
});

test('local input moves the player before any server response', () => {
  const client = new MotionClient();
  client.receive(snapshot(), 'me', 0, true);
  const pos = client.positions(16, 'me', right).me;
  assert(pos.x > 0);
  close(pos.x, C.PLAYER_SPEED * 0.016 * (0.016 / C.ACCEL_TIME));
});

test('reconciliation discards acknowledged commands and replays remaining movement once', () => {
  const client = new MotionClient();
  client.receive(snapshot(0, player({ vx: C.PLAYER_SPEED })), 'me', 0, true);
  client.advance(50, right);
  assert.equal(client.pending.length, 3);
  const oneStep = C.PLAYER_SPEED * Movement.STEP_MS / 1000;
  client.receive(snapshot(50, player({ x: oneStep, vx: C.PLAYER_SPEED, inputSeq: 1 })), 'me', 100);
  close(client.local.x, oneStep * 3);
  assert.deepEqual(client.pending.map(c => c.seq), [2, 3]);
  client.receive(snapshot(100, player({ x: oneStep * 3, inputSeq: 3 })), 'me', 150);
  close(client.local.x, oneStep * 3);
  assert.equal(client.pending.length, 0);
});

test('timestamp interpolation uses real samples and never extrapolates indefinitely', () => {
  const client = new MotionClient();
  for (let i = 0; i <= 3; i++) client.receive(snapshot(i * 50, player({ x: i * 50 })), 'spectator', i * 50, i === 0);
  close(client.positions(175, 'spectator', stop).me.x, 75);
  close(client.positions(1000, 'spectator', stop).me.x, 150);
  assert.equal(client.takeCommands().length, 0);
});

test('old snapshots and old rounds cannot undo a newer state', () => {
  const client = new MotionClient();
  client.receive(snapshot(100, player({ x: 100 })), 'me', 0, true);
  assert.equal(client.receive(snapshot(50, player({ x: -100 })), 'me', 1), false);
  client.receive(snapshot(200, player({ x: 200 }), 'next'), 'me', 2, true);
  assert.equal(client.receive(snapshot(300, player({ x: -300 })), 'me', 3), false);
  close(client.local.x, 200);
  assert.equal(client.seq, 0);
});

test('a stalled connection freezes prediction and bounds input history', () => {
  const client = new MotionClient();
  client.receive(snapshot(), 'me', 0, true);
  for (let t = 16; t < 4000; t += 16) client.advance(t, right);
  const before = client.local.x;
  client.advance(10000, right);
  close(client.local.x, before);
  assert(client.pending.length <= 120);
  assert(client.isStale(10000));
  client.reset();
  assert.equal(client.takeCommands().length, 0);
  assert.equal(client.positions(10001, 'me', right).me, undefined);
});

test('server rejects malformed batches and wrong rounds without changing input state', () => {
  const g = game();
  for (const data of [
    { roundId: 'old', commands: [], intent: right },
    packet(g, [null]), packet(g, [{ seq: 1.5, ...right }]),
    packet(g, [{ seq: 2, ...right }, { seq: 1, ...right }]),
    packet(g, [{ seq: 1, angle: Infinity, moving: true }]),
    packet(g, Array.from({ length: 33 }, (_, i) => ({ seq: i + 1, ...right }))),
    { roundId: g.roundId, commands: [] },
  ]) g.handleInput('me', data);
  const p = g.players.get('me');
  assert.equal(p.predicting, false);
  assert.equal(p.inputQueue.length, 0);
});

test('duplicate or excessive input cannot grant extra server movement time', () => {
  const g = game();
  let seq = 0;
  for (let tick = 1; tick <= 20; tick++) {
    const data = packet(g, Array.from({ length: 30 }, () => ({ seq: ++seq, ...right })));
    g.handleInput('me', data);
    const queued = g.players.get('me').inputQueue.length;
    g.handleInput('me', data);
    assert.equal(g.players.get('me').inputQueue.length, queued);
    g.handleInput('me', right); // Legacy input cannot bypass the time budget.
    g.tick(0.05, epoch + tick * 50);
    assert(g.players.get('me').inputQueue.length <= 120);
  }
  const k = (Movement.STEP_MS / 1000) / C.ACCEL_TIME;
  const expected = C.PLAYER_SPEED * (Movement.STEP_MS / 1000) * (60 - (1 - k) * (1 - (1 - k) ** 60) / k);
  close(g.players.get('me').x, expected);
});

test('server acknowledges movement only after applying it', () => {
  const g = game();
  g.handleInput('me', packet(g, [{ seq: 1, ...right }]));
  assert.equal(g.getFullState(epoch).players.me.inputSeq, 0);
  g.tick(0.05, epoch + 50);
  const s = g.getFullState(epoch + 50);
  assert.equal(s.players.me.inputSeq, 1);
  close(s.players.me.x, C.PLAYER_SPEED * (Movement.STEP_MS / 1000) ** 2 / C.ACCEL_TIME);
  assert.equal(s.roundId, g.roundId);
  assert.equal(s.serverTime, epoch + 50);
});

for (const rtt of [0, 100, 200]) {
  for (const effect of [null, 'dizzy']) {
  test(`prediction reconciles through ${rtt} ms RTT (${effect || 'normal'}) with delayed input and snapshots`, () => {
    const g = game();
    g.players.get('me').carrying = effect;
    const client = new MotionClient();
    client.receive({ ...g.getFullState(epoch) }, 'me', 0, true);
    const events = [];
    let now = 0, nextFrame = 0, firstMove = null;
    let lastInputDelivery = 0, lastStateDelivery = 0;
    g.io.emit = (name, state) => {
      if (name !== 'game:state') return;
      lastStateDelivery = Math.max(lastStateDelivery, now + rtt / 2 + (now % 150 === 0 ? 20 : 0));
      events.push({ at: lastStateDelivery, type: 'state', data: state });
    };
    for (now = 0; now <= 2500; now++) {
      events.sort((a, b) => a.at - b.at);
      while (events.length && events[0].at <= now) {
        const e = events.shift();
        if (e.type === 'input') g.handleInput('me', e.data);
        else client.receive(e.data, 'me', now);
      }
      if (now > 0 && now % 50 === 0) g.tick(0.05, epoch + now);
      if (now >= nextFrame) {
        const pos = client.positions(now, 'me', now >= 100 && now < 1000 ? right : stop).me;
        if (pos.x > 0.001 && firstMove === null) firstMove = now;
        nextFrame += Movement.STEP_MS;
      }
      if (now % 50 === 0) {
        const commands = client.takeCommands();
        if (commands.length) {
          lastInputDelivery = Math.max(lastInputDelivery, now + rtt / 2);
          events.push({ at: lastInputDelivery, type: 'input', data: packet(g, commands, now >= 100 && now < 1000 ? right : stop) });
        }
      }
    }
    assert(firstMove <= 134, 'local response should not wait for the round trip');
    close(client.local.x, g.players.get('me').x);
    assert(client.pending.length < 30);
    assert(Number.isFinite(client.local.x));
  });
  }
}

test('prediction has the same movement speed at 30, 60 and 120 rendering Hz', () => {
  const positions = [];
  for (const hz of [30, 60, 120]) {
    const client = new MotionClient();
    client.receive(snapshot(), 'me', 0, true);
    for (let frame = 1; frame <= hz; frame++) {
      const now = frame * 1000 / hz;
      // Keep the connection fresh without acknowledging any input yet.
      client.receive(snapshot(now), 'me', now);
      client.positions(now, 'me', right);
    }
    positions.push(client.local.x);
  }
  assert(positions[0] > C.PLAYER_SPEED * 0.9);
  for (const x of positions) close(x, positions[0]);
});

test('a stun correction stops local movement and a dash uses the authoritative direction', () => {
  const client = new MotionClient();
  client.receive(snapshot(), 'me', 0, true);
  client.advance(50, right);
  client.receive(snapshot(50, player({ x: 10, inputSeq: 3, stunUntil: epoch + 500 })), 'me', 100);
  close(client.positions(150, 'me', right).me.x, 10);
  client.receive(snapshot(100, player({ x: 10, inputSeq: 6, dashUntil: epoch + 500, dashAngle: Math.PI / 2 })), 'me', 150);
  const pos = client.positions(200, 'me', right).me;
  close(pos.x, 10);
  assert(pos.y > 0);
});

test('snapshot history remains bounded during a long match', () => {
  const client = new MotionClient();
  for (let i = 0; i < 4000; i++) client.receive(snapshot(i * 50), 'spectator', i * 50, i === 0);
  assert.equal(client.snapshots.length, 32);
  assert.equal(client.local, null);
});


test('tick snapshots retain static mud for prediction and a new round clears it', () => {
  const client = new MotionClient();
  const muds = [{ x: 0, y: 0, r: 100 }];
  client.receive({ ...snapshot(), muds }, 'me', 0, true);
  client.advance(50, stop);
  const tick = snapshot(50);
  delete tick.muds;
  client.receive(tick, 'me', 50);
  close(client.positions(66, 'me', right).me.x,
    C.PLAYER_SPEED * C.MUD_MULT * 0.016 * (0.016 / C.ACCEL_TIME));
  client.receive({ ...snapshot(100), roundId: 'next', muds: [] }, 'me', 100, true);
  assert.deepEqual(client.world.muds, []);
});

test('rejoining resets old movement commands and accepts a fresh sequence', () => {
  const g = game();
  const p = g.players.get('me');
  p.token = 'test-rejoin-token';
  g.handleInput('me', packet(g, [{ seq: 50, ...right }]));
  p.vx = C.PLAYER_SPEED;
  g.handleDisconnect('me');
  const x = p.x;
  g.tick(0.05, epoch + 50);
  close(p.x, x);
  assert.equal(p.inputQueue.length, 0);
  assert(g.rejoin(p.token, 'new-me'));
  assert.equal(p.inputSeq, 0);
  assert.equal(p.receivedInputSeq, 0);
  g.handleInput('new-me', packet(g, [{ seq: 1, ...right }]));
  g.tick(0.05, epoch + 100);
  assert.equal(p.inputSeq, 1);
  assert(p.x > x);
});
