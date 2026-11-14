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
  Movement.dash(dash, epoch - 50, epoch, world);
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
  for (const effect of [null, 'dizzy', 'dash']) {
  test(`prediction reconciles through ${rtt} ms RTT (${effect || 'normal'}) with delayed input and snapshots`, (t) => {
    const g = game();
    g.players.get('me').carrying = effect === 'dash' ? null : effect;
    const client = new MotionClient();
    client.receive({ ...g.getFullState(epoch) }, 'me', 0, true);
    const events = [];
    let now = 0, nextFrame = 0, firstMove = null;
    t.mock.method(Date, 'now', () => epoch + now);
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
        else if (e.type === 'dash') g.handleDash('me');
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
          if (effect === 'dash' && now === 300) events.push({ at: lastInputDelivery, type: 'dash' });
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


for (const tickMs of [16, 33, 50, 100]) {
  test('dash travels exactly 234 units at every tick phase (' + tickMs + ' ms)', (t) => {
    let now = epoch;
    t.mock.method(Date, 'now', () => now);
    for (const phase of [0, Math.floor(tickMs / 2), tickMs - 1]) {
      for (const predicting of [false, true]) {
        const g = game(), p = g.players.get('me');
        p.facing = 0;
        now = epoch + phase;
        if (predicting) g.handleInput('me', packet(g, [], stop));
        g.handleDash('me');
        let seq = 0;
        for (let ms = tickMs; ms <= 500; ms += tickMs) {
          now = epoch + ms;
          if (predicting) g.handleInput('me', packet(g,
            Array.from({ length: Math.ceil(tickMs / Movement.STEP_MS) }, () => ({ seq: ++seq, ...stop })), stop));
          g.tick(tickMs / 1000, now);
        }
        close(p.x, C.DASH_SPEED * C.DASH_TIME / 1000);
        close(p.y, 0);
      }
    }
  });
}

test('dash catches a collision in its last partial tick', (t) => {
  t.mock.method(Date, 'now', () => epoch);
  const g = game(), p = g.players.get('me');
  p.dashStartedAt = epoch; p.dashUntil = epoch + 25; p.dashAngle = 0;
  Object.assign(g.players.get('other'), { x: 74, y: 0 });
  g.handleInput('me', packet(g, [1, 2, 3].map(seq => ({ seq, ...stop })), stop));
  g.tick(0.05, epoch + 50);
  assert.equal(g.stats.get('me').dashHits, 1);
});

test('dash hits the first contact rather than player insertion order', (t) => {
  t.mock.method(Date, 'now', () => epoch);
  const g = new Game({ emit() {} }, ['me', 'far', 'near'].map(id => [id, { name: id }]), () => {});
  g.muds = []; g.bushes = []; g.endsAt = epoch + 10000; g.nextSpawnAt = g.nextHotAt = Infinity;
  Object.assign(g.players.get('me'), { x: 0, y: 0, facing: 0 });
  Object.assign(g.players.get('far'), { x: 110, y: 0 });
  Object.assign(g.players.get('near'), { x: 60, y: 0 });
  g.handleDash('me'); g.tick(.05, epoch + 50);
  assert(g.players.get('near').stunUntil > epoch);
  assert.equal(g.players.get('far').stunUntil, 0);
  close(g.players.get('me').x, 6);
});

test('a standing dash retains the direction of the previous dash', (t) => {
  let now = epoch; t.mock.method(Date, 'now', () => now);
  const g = game(), p = g.players.get('me');
  g.handleInput('me', packet(g, [], right)); g.handleDash('me');
  g.handleInput('me', packet(g, [], stop));
  now += 3000; g.handleDash('me');
  close(p.dashAngle, 0);
});

test('pickup and deposit wait for the movement sequence they follow', (t) => {
  t.mock.method(Date, 'now', () => epoch);
  for (const depositing of [false, true]) {
    const g = game(), p = g.players.get('me');
    p.vx = C.PLAYER_SPEED;
    if (depositing) { p.carrying = 'blind'; g.crates[0].x = 80; g.crates[0].y = 0; }
    else g.addGroundMushroom('speed', 75, 0);
    g.handleInput('me', packet(g, [1, 2, 3].map(seq => ({ seq, ...right }))));
    g.handleAction('me', 3);
    assert.equal(p.pendingActions[0].seq, 3);
    g.tick(.05, epoch + 50);
    assert.equal(p.pendingActions.length, 0);
    if (depositing) { assert.equal(g.crates[0].mushrooms.length, 1); assert.equal(g.mushrooms.size, 0); }
    else { assert.equal(p.carrying, 'speed'); assert.equal(g.mushrooms.size, 0); }
  }
});

test('pending actions are bounded, reject unknown sequences and are never silently dropped', (t) => {
  let now = epoch; t.mock.method(Date, 'now', () => now);
  const g = game(), p = g.players.get('me');
  g.handleAction('me', 100); assert.equal(p.pendingActions.length, 0);   // movement never received
  g.handleInput('me', packet(g, [1, 2, 3, 4].map(seq => ({ seq, ...stop })), stop));
  g.handleAction('me', 4);
  for (let n = 0; n < 100; n++) g.handleAction('me', 4);                 // spam within the cooldown
  assert.deepEqual(p.pendingActions, [{ seq: 4, at: epoch }]);
  for (let n = 1; n <= 10; n++) { now = epoch + n * C.ACTION_COOLDOWN; g.handleAction('me', 4); }
  assert.equal(p.pendingActions.length, C.MAX_PENDING_ACTIONS);
  // the movement never gets processed (no server time passes for it), yet the
  // first press still happens once it has waited ACTION_MAX_WAIT
  g.addGroundMushroom('speed', p.x, p.y);
  now = epoch + C.ACTION_MAX_WAIT + 1;
  g.tick(0, now);
  assert.equal(p.carrying, 'speed');
});

test('after a network stall the input backlog catches up and actions still happen', (t) => {
  let now = epoch; t.mock.method(Date, 'now', () => now);
  const g = game(), p = g.players.get('me');
  g.addGroundMushroom('speed', p.x, p.y);
  let seq = 0;
  const burst = (n) => Array.from({ length: n }, () => ({ seq: ++seq, ...stop }));
  for (let i = 0; i < 10; i++) { g.handleInput('me', packet(g, burst(3), stop)); now += 50; g.tick(.05, now); }
  for (let i = 0; i < 12; i++) { now += 50; g.tick(.05, now); }                     // 600 ms: nothing arrives
  const stalled = burst(36);
  g.handleInput('me', packet(g, stalled.slice(0, 32), stop));
  g.handleInput('me', packet(g, stalled.slice(32), stop));
  for (let i = 0; i < 10; i++) { g.handleInput('me', packet(g, burst(3), stop)); now += 50; g.tick(.05, now); }
  assert.ok(p.receivedInputSeq - p.inputSeq <= 3, 'backlog drained: ' + (p.receivedInputSeq - p.inputSeq));
  g.handleInput('me', packet(g, burst(3), stop));
  g.handleAction('me', seq);
  now += 50; g.tick(.05, now);
  assert.equal(p.carrying, 'speed');
});

test('expired rounds, rotten items and expired rejoin tokens are rejected before cleanup', (t) => {
  let now = epoch; t.mock.method(Date, 'now', () => now);
  const g = game(), p = g.players.get('me');
  g.addGroundMushroom('speed', 0, 0);
  [...g.mushrooms.values()][0].born = epoch - g.cfg.rotTime * 1000;
  g.handleAction('me'); assert.equal(p.carrying, null);
  p.token = 'expiry-test-token'; g.handleDisconnect('me');
  now = p.awayUntil; assert.equal(g.rejoin(p.token, 'new-id'), false);
  const h = game(), q = h.players.get('me');
  h.endsAt = now; q.carrying = 'blind';
  Object.assign(q, { x: h.crates[0].x, y: h.crates[0].y });
  h.crates[0].mushrooms = Array(h.winCount - 1).fill('slow');
  let result; h.io.emit = (name, data) => { if (name === 'game:end') result = data; };
  h.handleAction('me'); assert.equal(result.reason, 'timeout');
  assert.equal(h.crates[0].mushrooms.length, h.winCount - 1);
});

test('picking up a mushroom cancels an active dash', (t) => {
  t.mock.method(Date, 'now', () => epoch);
  const g = game(), p = g.players.get('me');
  g.addGroundMushroom('speed', 0, 0);
  g.handleDash('me'); g.handleAction('me');
  assert.equal(p.carrying, 'speed'); assert.equal(p.dashUntil, 0);
});

test('remote dash and carried-item state use the interpolated timeline', () => {
  const c = new MotionClient();
  c.receive(snapshot(0, player({ x: 0, carrying: null, dashing: false })), 'spectator', 0, true);
  c.receive(snapshot(50, player({ x: 65, carrying: 'speed', dashing: true })), 'spectator', 50);
  close(c.positions(50, 'spectator', stop).me.x, 0);
  assert.equal(c.renderPlayers.me.carrying, null); assert.equal(c.renderPlayers.me.dashing, false);
  c.positions(150, 'spectator', stop);
  assert.equal(c.renderPlayers.me.carrying, 'speed'); assert.equal(c.renderPlayers.me.dashing, true);
});

test('dash snapshots do not replay old walking commands as extra dash distance', () => {
  const c = new MotionClient();
  c.receive(snapshot(), 'me', 0, true); c.advance(100, right);
  c.receive(snapshot(50, player({ x: 65, dashStartedAt: epoch, dashUntil: epoch + 180 })), 'me', 100);
  close(c.local.x, 65);
  close(c.positions(150, 'me', stop).me.x, 130);
});

for (const hz of [30, 60, 120]) {
  test('client dash is exactly 234 units at ' + hz + ' FPS', () => {
    const c = new MotionClient();
    c.receive(snapshot(0, player({ dashStartedAt: epoch, dashUntil: epoch + C.DASH_TIME })), 'me', 0, true);
    for (let f = 1; f <= hz / 2; f++) c.positions(f * 1000 / hz, 'me', stop);
    close(c.local.x, 234);
  });
}


test('an action executes at its sequence before later movement in the same tick', (t) => {
  t.mock.method(Date, 'now', () => epoch);
  const g = game(), p = g.players.get('me');
  p.vx = C.PLAYER_SPEED; p.carrying = 'blind';
  g.crates[0].x = -65; g.crates[0].y = 0;
  g.handleInput('me', packet(g, [1, 2, 3].map(seq => ({ seq, ...right }))));
  g.handleAction('me', 1);
  g.tick(.05, epoch + 50);
  assert.equal(g.crates[0].mushrooms.length, 1);
  assert.equal(g.mushrooms.size, 0);
  assert.equal(p.inputSeq, 3);
});


test('queued hits use moved target positions independently of player iteration order', (t) => {
  t.mock.method(Date, 'now', () => epoch + 50);
  for (const reverse of [false, true]) {
    const g = game();
    Object.assign(g.players.get('other'), { x: 85, y: 0, vx: -C.PLAYER_SPEED, vy: 0, carrying: 'blind' });
    if (reverse) g.players = new Map([...g.players].reverse());
    g.handleInput('me', packet(g, [{ seq: 1, ...stop }], stop));
    g.handleInput('other', packet(g, [1, 2, 3].map(seq => ({ seq, angle: Math.PI, moving: true })), { angle: Math.PI, moving: true }));
    g.handleAction('me', 1); g.tick(.05, epoch + 50);
    assert.equal(g.stats.get('me').hits, 1);
    close(g.players.get('other').x, C.PLAYER_RADIUS * 2);
    close(g.players.get('me').x, 0);
  }
});

test('rejoining cannot overwrite an existing player or their stats and crate membership', (t) => {
  t.mock.method(Date, 'now', () => epoch);
  const g = game();
  g.players.get('me').token = g.players.get('other').token = 'shared-token-123';
  g.handleDisconnect('me');
  const before = g.getFullState(epoch);
  assert.equal(g.rejoin('shared-token-123', 'other'), false);
  assert.deepEqual(g.getFullState(epoch), before);
  assert.equal(g.stats.size, 2);
  assert.equal(g.rejoin('shared-token-123', 'replacement'), true);
  assert.equal(g.players.size, 2); assert.equal(g.stats.size, 2);
  assert(g.players.has('other')); assert(g.players.has('replacement'));
});


for (const [type, expectedX] of [['speed', 14.76417824074074], ['slow', 11.739872685185183], ['reverse', 7.9594907407407405]]) {
  test('pickup applies ' + type + ' to remaining movement in the same tick', (t) => {
    t.mock.method(Date, 'now', () => epoch);
    const g = game(), p = g.players.get('me');
    p.vx = C.PLAYER_SPEED;
    g.addGroundMushroom(type, 0, 0);
    g.handleInput('me', packet(g, [1, 2, 3].map(seq => ({ seq, ...right }))));
    g.handleAction('me', 1); g.tick(.05, epoch + 50);
    assert.equal(p.carrying, type); close(p.x, expectedX);
  });
}

test('queued hits also miss consistently when the target moves out of range', (t) => {
  t.mock.method(Date, 'now', () => epoch + 50);
  for (const reverse of [false, true]) {
    const g = game();
    Object.assign(g.players.get('other'), { x: 75, y: 0, vx: C.PLAYER_SPEED, vy: 0, carrying: 'blind' });
    if (reverse) g.players = new Map([...g.players].reverse());
    g.handleInput('me', packet(g, [{ seq: 1, ...stop }], stop));
    g.handleInput('other', packet(g, [1, 2, 3].map(seq => ({ seq, ...right }))));
    g.handleAction('me', 1); g.tick(.05, epoch + 50);
    assert.equal(g.stats.get('me').hits, 0); close(g.players.get('other').x, 88);
  }
});
