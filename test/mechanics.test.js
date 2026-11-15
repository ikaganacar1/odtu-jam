const assert = require('node:assert/strict');
const test = require('node:test');
const C = require('../shared/constants');
const Game = require('../server/game');
const useClock = require('../test-support/clock');

// Two-player (or four-player teams) game with a controllable clock and the
// players placed by hand so each mechanic can be checked in isolation.
function setup(t, { players = 2, mode = 'ffa', tokens = false } = {}) {
  const clock = useClock(t, { date: true });
  const events = [];
  const entries = Array.from({ length: players }, (_, i) => ['p' + i, { name: 'P' + i, token: tokens ? 'token-p' + i : undefined }]);
  const game = new Game({ emit: (event, data) => events.push({ event, data }) }, entries, () => {}, { mode });
  game.bushes = [];
  game.muds = [];
  game.start();
  game.mushrooms.clear();
  game.nextSpawnAt = game.nextHotAt = Infinity;
  const p = (id) => game.players.get(id);
  const place = (id, x, y) => { p(id).x = x; p(id).y = y; };
  const press = (id) => { clock.tick(C.ACTION_COOLDOWN); game.handleAction(id); };
  return { game, events, clock, p, place, press };
}

test('each hit hooks the carrier toward the hitter and three hits snatch + stun', (t) => {
  const { game, clock, p, place, press } = setup(t);
  place('p0', 0, 0);
  place('p1', 75, 0);
  p('p1').carrying = 'speed';
  press('p0');
  assert.equal(p('p0').tackle.hits, 1);
  assert.ok(p('p1').x < 75, 'carrier was pulled toward the hitter');
  assert.ok(p('p1').x >= C.PLAYER_RADIUS * 2, 'but not into the hitter');
  press('p0');
  press('p0');
  assert.equal(p('p0').carrying, 'speed');
  assert.equal(p('p1').carrying, null);
  assert.ok(p('p1').stunUntil > Date.now());
  // stunned players can't act
  p('p1').x = 30;
  game.handleAction('p1');
  assert.equal(p('p0').carrying, 'speed');
  clock.tick(0);
});

test('the hit counter decays one step at a time', (t) => {
  const { game, clock, p, place, press } = setup(t);
  place('p0', 0, 0);
  place('p1', 60, 0);
  p('p1').carrying = 'slow';
  press('p0');
  press('p0');
  assert.equal(p('p0').tackle.hits, 2);
  clock.tick(C.TACKLE_DECAY);
  assert.equal(p('p0').tackle.hits, 1);
  clock.tick(C.TACKLE_DECAY);
  assert.equal(p('p0').tackle, null);
  assert.equal(game.ended, false);
});

test('dash is blocked while carrying and stuns an enemy it rams', (t) => {
  const { game, clock, p, place } = setup(t);
  place('p0', 0, 0);
  place('p1', 150, 0);
  p('p0').carrying = 'speed';
  game.handleDash('p0');
  assert.equal(p('p0').dashUntil, 0);
  p('p0').carrying = null;
  game.handleInput('p0', { angle: 0, moving: true });
  game.handleDash('p0');
  clock.tick(C.DASH_TIME + C.TICK_INTERVAL);
  assert.ok(p('p1').stunUntil > Date.now(), 'rammed player is stunned');
  assert.equal(game.stats.get('p0').dashHits, 1);
  game.handleDash('p0');
  assert.ok(p('p0').dashUntil < Date.now(), 'cooldown prevents an immediate second dash');
});

test('a crate cannot be robbed while its owner stands in it', (t) => {
  const { game, p, place, press } = setup(t);
  const crate = game.crates[1];
  crate.mushrooms.push('blind');
  place('p1', crate.x, crate.y);
  place('p0', crate.x + 20, crate.y);
  press('p0');
  assert.equal(p('p0').carrying, null);
  place('p1', 0, 0);
  press('p0');
  assert.equal(p('p0').carrying, 'blind');
});

test('team mode shares a crate, skips teammates and needs the team win count', (t) => {
  const { game, events, p, place, press } = setup(t, { players: 4, mode: 'teams' });
  assert.equal(game.mode, 'teams');
  assert.equal(game.crates.length, 2);
  assert.equal(game.winCount, C.teamWinCount(2));
  assert.equal(p('p0').side, p('p2').side);
  // teammates can't be hit
  place('p0', 0, 0);
  place('p2', 50, 0);
  p('p2').carrying = 'speed';
  press('p0');
  assert.equal(p('p0').tackle, null);
  // filling the shared crate wins for the whole team
  const crate = game.crates[p('p0').side];
  for (let i = 0; i < game.winCount - 1; i++) crate.mushrooms.push('slow');
  place('p2', crate.x, crate.y);
  place('p0', 400, 400);
  press('p2');
  const end = events.find((e) => e.event === 'game:end');
  assert.ok(end, 'game ended');
  assert.deepEqual(end.data.winnerIds.sort(), ['p0', 'p2']);
  assert.ok(Array.isArray(end.data.stats) && end.data.stats.length === 4);
});

test('team mode falls back to free-for-all with a single player', (t) => {
  const { game } = setup(t, { players: 1, mode: 'teams' });
  assert.equal(game.mode, 'ffa');
});

test('a dash hits a target it passes between two ticks (no tunneling)', (t) => {
  const { game, clock, p, place } = setup(t);
  // one tick of dash moves ~65 units; put the target where neither endpoint is within the hit radius
  place('p0', 0, 0);
  place('p1', 32, 50);
  game.handleInput('p0', { angle: 0, moving: true });
  game.handleDash('p0');
  clock.tick(C.TICK_INTERVAL);
  assert.ok(p('p1').stunUntil > Date.now(), 'target on the swept path is stunned');
});

test('getting stunned cancels a dash in progress', (t) => {
  const { game, clock, p, place } = setup(t);
  place('p0', 0, 0);
  place('p1', 300, 0);
  game.handleInput('p1', { angle: Math.PI, moving: true });
  game.handleDash('p1');
  assert.ok(p('p1').dashUntil > Date.now());
  game.stun(p('p1'), Date.now() + 500);
  assert.equal(p('p1').dashUntil, 0);
  const x = p('p1').x;
  clock.tick(C.TICK_INTERVAL);
  assert.equal(p('p1').x, x, 'stunned player no longer moves');
});

test('terrain is sent with the start state but not in every tick', (t) => {
  const { events, clock } = setup(t);
  const start = events.find((e) => e.event === 'game:start').data;
  assert.ok(Array.isArray(start.bushes) && Array.isArray(start.muds));
  clock.tick(C.TICK_INTERVAL);
  const tick = events.find((e) => e.event === 'game:state').data;
  assert.equal(tick.bushes, undefined);
  assert.equal(tick.muds, undefined);
});

test('a snatch stuns the victim for SNATCH_STUN (1.5 s)', (t) => {
  const { p, place, press } = setup(t);
  place('p0', 0, 0);
  place('p1', 50, 0);
  p('p1').carrying = 'speed';
  press('p0'); press('p0'); press('p0');
  assert.equal(C.SNATCH_STUN, 1500);
  assert.equal(p('p1').stunUntil - Date.now(), C.SNATCH_STUN);
});

test('a dash knocks the target back, much farther if they were defending their crate', (t) => {
  const { game, clock, p, place } = setup(t);
  // in the open
  place('p0', -200, 0);
  place('p1', -100, 0);
  game.handleInput('p0', { angle: 0, moving: true });
  game.handleDash('p0');
  clock.tick(C.TICK_INTERVAL * 2);
  const openPush = p('p1').x - -100;
  assert.ok(openPush >= C.DASH_KNOCKBACK * 0.9, 'pushed along the dash: ' + openPush);
  // defending own crate
  const crate = game.crates[1];
  const ang = Math.atan2(-crate.y, -crate.x);              // dash from the center side toward the crate
  p('p1').stunUntil = 0;
  p('p0').dashReadyAt = 0;
  place('p1', crate.x, crate.y);
  place('p0', crate.x - Math.cos(ang + Math.PI) * -100, crate.y - Math.sin(ang + Math.PI) * -100);
  game.handleInput('p0', { angle: Math.atan2(crate.y - p('p0').y, crate.x - p('p0').x), moving: true });
  game.handleDash('p0');
  clock.tick(C.TICK_INTERVAL * 2);
  const moved = Math.hypot(p('p1').x - crate.x, p('p1').y - crate.y);
  assert.ok(moved > C.CRATE_RADIUS, 'defender knocked out of the crate zone: ' + moved);
});

test('ramming a carrier counts as one hit, so two presses snatch', (t) => {
  const { game, clock, p, place, press } = setup(t);
  place('p0', 0, 0);
  place('p1', 100, 0);
  p('p1').carrying = 'slow';
  game.handleInput('p0', { angle: 0, moving: true });
  game.handleDash('p0');
  clock.tick(C.TICK_INTERVAL * 2);
  game.handleInput('p0', { angle: 0, moving: false });
  assert.equal(p('p0').tackle.hits, C.DASH_TACKLE_HITS);
  place('p0', p('p1').x - 60, p('p1').y);                   // walk back into range
  press('p0');
  assert.equal(p('p0').carrying, null);
  press('p0');
  assert.equal(p('p0').carrying, 'slow');
});

test('a dropped player keeps their spot and can rejoin with their token', (t) => {
  const { game, events, clock, p } = setup(t, { tokens: true });
  game.crates[p('p0').side].mushrooms.push('speed');
  p('p0').carrying = 'blind';
  game.handleDisconnect('p0');
  assert.ok(game.players.has('p0'));
  assert.equal(p('p0').carrying, null, 'carried mushroom dropped');
  clock.tick(5000);
  assert.equal(game.ended, false);
  assert.equal(game.rejoin('wrong-token', 'x'), false);
  assert.equal(game.rejoin('token-p0', 'p0-new'), true);
  assert.ok(game.players.has('p0-new') && !game.players.has('p0'));
  assert.equal(game.players.get('p0-new').awayUntil, 0);
  assert.ok(game.crates[game.players.get('p0-new').side].members.includes('p0-new'));
  assert.ok(game.stats.has('p0-new'));
  assert.ok(events.some((e) => e.event === 'game:event' && e.data.kind === 'back'));
});

test('a dropped player who never comes back is removed after the window', (t) => {
  const { game, events, clock } = setup(t, { tokens: true });
  game.handleDisconnect('p1');
  clock.tick(C.RECONNECT_WINDOW * 1000 - 1000);
  assert.equal(game.ended, false);
  clock.tick(2000);
  assert.equal(game.ended, true);
  assert.equal(events.find((e) => e.event === 'game:end').data.reason, 'abandoned');
});

test('team mode never has more than teams × win − 1 mushrooms in play', (t) => {
  const { game, p } = setup(t, { players: 4, mode: 'teams' });
  assert.equal(game.winCount, 7);
  assert.equal(game.mushroomCap, 13);
  game.nextSpawnAt = game.nextHotAt = 0;
  for (let i = 0; i < 400; i++) { game.spawnMushroom(true); game.spawnHotMushroom(); }
  assert.equal(game.totalMushrooms(), 13);
  // mushrooms in crates and on backs count toward the cap too
  const ground = [...game.mushrooms.values()];
  game.mushrooms.delete(ground[0].id);
  game.crates[0].mushrooms.push(ground[0].type);
  game.mushrooms.delete(ground[1].id);
  p('p1').carrying = ground[1].type;
  game.spawnMushroom(true);
  assert.equal(game.totalMushrooms(), 13);
  assert.equal(game.getFullState().mushroomCap, 13);
});

test('free-for-all has no total mushroom cap', (t) => {
  const { game } = setup(t);
  assert.equal(game.mushroomCap, null);
  assert.equal(game.capReached(), false);
});

test('ground mushrooms rot away after rotTime seconds', (t) => {
  const { game, events, clock } = setup(t);
  game.addGroundMushroom('speed', 100, 100);
  const id = [...game.mushrooms.keys()][0];
  clock.tick(game.cfg.rotTime * 1000 - 500);
  assert.ok(game.mushrooms.has(id));
  assert.ok(game.getFullState().mushrooms[0].rot <= 500);
  clock.tick(1000);
  assert.equal(game.mushrooms.has(id), false);
  assert.ok(events.some((e) => e.event === 'game:event' && e.data.kind === 'rot'));
});

test('round settings change duration, win count, tackle hits, dash cooldown and rot', (t) => {
  useClock(t, { date: true });
  const entries = [['a', { name: 'A' }], ['b', { name: 'B' }]];
  const game = new Game({ emit() {} }, entries, () => {}, {
    settings: { duration: 120, winCount: 3, tackleHits: 2, dashCooldown: 1, rotTime: 0, spawnRate: 2, bogus: 9 },
  });
  game.start();
  assert.equal(game.endsAt - Date.now(), 120000);
  assert.equal(game.winCount, 3);
  assert.equal(game.cfg.tackleHits, 2);
  assert.equal(game.cfg.bogus, undefined);
  game.handleDash('a');
  assert.equal(game.players.get('a').dashReadyAt - Date.now(), 1000);
  assert.equal(game.getFullState().cfg.rotTime, 0);
  assert.equal(game.getFullState(Date.now(), false).cfg, undefined, 'cfg only in full states');
  game.endGame('timeout');
});
