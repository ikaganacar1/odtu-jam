const assert = require('node:assert/strict');
const test = require('node:test');
const C = require('../shared/constants');
const Game = require('../server/game');
const useClock = require('../test-support/clock');

// Two-player (or four-player teams) game with a controllable clock and the
// players placed by hand so each mechanic can be checked in isolation.
function setup(t, { players = 2, mode = 'ffa' } = {}) {
  const clock = useClock(t, { date: true });
  const events = [];
  const entries = Array.from({ length: players }, (_, i) => ['p' + i, { name: 'P' + i }]);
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

test('team mode falls back to free-for-all with too few players', (t) => {
  const { game } = setup(t, { players: 2, mode: 'teams' });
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
