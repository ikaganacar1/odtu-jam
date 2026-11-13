// Shared between server (require) and client (<script>) — keep it plain JS.
const CONSTANTS = {
  WORLD_WIDTH: 2000,
  WORLD_HEIGHT: 2000,
  TICK_RATE: 20,          // server simulation ticks per second
  TICK_INTERVAL: 50,      // ms, = 1000 / TICK_RATE
  PLAYER_SPEED: 200,      // world units per second
  PLAYER_RADIUS: 16,
  GAME_DURATION: 180,     // seconds
  START_DELAY: 3,         // lobby countdown seconds once everyone is ready
  MIN_PLAYERS: 1,
  MAX_PLAYERS: 20,
  NAME_MAX_LENGTH: 16,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CONSTANTS;
}
