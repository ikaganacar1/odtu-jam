const assert = require('node:assert/strict');
const test = require('node:test');
const C = require('../shared/constants');
const Game = require('../server/game');
const useClock = require('../test-support/clock');

function setup(t) {
  const clock = useClock(t, { date: true });
  const events = [];
  let endCount = 0;
  const entries = Array.from({ length: C.MIN_PLAYERS }, (_, i) => ['player-' + i, { name: 'Player ' + i }]);
  const game = new Game({ emit: (event, data) => events.push({ event, data }) }, entries, () => { endCount++; });
  return { game, events, endCount: () => endCount, clock };
}

test('starting a round twice creates only one simulation and one start event', (t) => {
  const { game, events, clock } = setup(t);
  game.start();
  game.start();
  assert.equal(events.filter((e) => e.event === 'game:start').length, 1);
  clock.tick(C.TICK_INTERVAL);
  assert.equal(events.filter((e) => e.event === 'game:state').length, 1);
});

test('an ended round cannot be restarted', (t) => {
  const { game, events, endCount, clock } = setup(t);
  game.start();
  game.endGame('timeout');
  game.start();
  clock.tick(C.TICK_INTERVAL * 5);
  assert.equal(events.filter((e) => e.event === 'game:start').length, 1);
  assert.equal(events.filter((e) => e.event === 'game:state').length, 0);
  assert.equal(endCount(), 1);
});

test('a late tick after the round ends cannot mutate or publish the old state', (t) => {
  const { game, events } = setup(t);
  game.start();
  game.handleInput('player-0', { angle: 0, moving: true });
  game.endGame('timeout');
  const before = game.getFullState();
  const eventCount = events.length;
  game.tick(0.05, Date.now() + 50);
  assert.deepEqual(game.getFullState(), before);
  assert.equal(events.length, eventCount);
});

test('the round ends at its deadline and stops publishing afterward', (t) => {
  const { game, events, endCount, clock } = setup(t);
  game.start();
  clock.tick(C.GAME_DURATION * 1000 - C.TICK_INTERVAL);
  assert.equal(endCount(), 0);
  clock.tick(C.TICK_INTERVAL);
  assert.equal(endCount(), 1);
  const ends = events.filter((e) => e.event === 'game:end');
  assert.equal(ends.length, 1);
  assert.equal(ends[0].data.reason, 'timeout');
  const eventCount = events.length;
  clock.tick(10000);
  assert.equal(events.length, eventCount);
  assert.equal(endCount(), 1);
});

test('ending a round repeatedly invokes the callback and broadcasts the result once', (t) => {
  const { game, events, endCount } = setup(t);
  game.start();
  game.endGame('timeout');
  game.endGame('abandoned');
  assert.equal(endCount(), 1);
  assert.equal(events.filter((e) => e.event === 'game:end').length, 1);
});

test('spectator and unknown disconnects do not end a round or remove players', (t) => {
  const { game, events, endCount, clock } = setup(t);
  game.start();
  game.addSpectator('spectator');
  game.handleDisconnect('spectator');
  game.handleDisconnect('unknown');
  clock.tick(C.TICK_INTERVAL);
  const state = events.find((e) => e.event === 'game:state').data;
  assert.equal(Object.keys(state.players).length, C.MIN_PLAYERS);
  assert.equal(endCount(), 0);
});
