// Shared between server (require) and client (<script>) — keep it plain JS.
const CONSTANTS = {
  // Round map centered at (0,0). Radius grows with player count so 2 players
  // aren't lost in a huge field and 10 players aren't crammed.
  MAP_RADIUS_BASE: 650,
  MAP_RADIUS_PER_PLAYER: 95,   // radius = BASE + PER_PLAYER * players
  CRATE_RING: 0.72,            // crates sit on a ring at this fraction of the radius
  VISION_RADIUS: 380,          // players only see this far around themselves
  CAMERA_VIEW_HEIGHT: 800,     // world units shown vertically on screen

  TICK_RATE: 20,               // server simulation ticks per second
  TICK_INTERVAL: 50,           // ms, = 1000 / TICK_RATE
  PLAYER_SPEED: 260,           // world units per second
  PLAYER_RADIUS: 24,
  GAME_DURATION: 180,          // seconds; if nobody reaches WIN_COUNT, most mushrooms wins
  START_DELAY: 3,              // lobby countdown seconds once everyone is ready
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 10,
  NAME_MAX_LENGTH: 16,

  CRATE_RADIUS: 75,            // interaction radius around crate center
  PLAYER_COLORS: [
    '#3b82f6', '#f97316', '#facc15', '#14b8a6', '#ef4444',
    '#a3e635', '#e879f9', '#f8fafc', '#22d3ee', '#fb7185',
  ],
  WIN_COUNT: 5,

  // Actions
  PICKUP_RANGE: 45,            // distance from player edge to mushroom center
  ACTION_COOLDOWN: 200,        // ms between action presses
  TACKLE_RANGE: 80,            // center-to-center distance to hit a carrier
  TACKLE_HITS: 3,              // presses needed to snatch a carried mushroom
  TACKLE_WINDOW: 1500,         // ms allowed between consecutive hits

  // Mushroom spawning — tuned (bot sim) so a round lasts ~2-3 minutes and
  // ground mushrooms are scarce enough that stealing pays off.
  // Interval between spawns = SPAWN_FACTOR / players^SPAWN_EXP seconds, clamped, ±30% jitter.
  SPAWN_FACTOR: 36,
  SPAWN_EXP: 0.75,             // <1: more players → more mushrooms, but less per player
  SPAWN_INTERVAL_MIN: 4,       // seconds
  SPAWN_INTERVAL_MAX: 20,      // seconds
  INITIAL_MUSHROOMS_PER_PLAYER: 0.5,
  MAX_GROUND_PER_PLAYER: 0.6,  // ground cap = ceil(players * this) + 1
  SPAWN_CRATE_CLEARANCE: 230,  // don't spawn mushrooms this close to a crate

  // Each mushroom type applies its effect to whoever picks it up (from the
  // ground, a crate, or snatched from another player) for `duration` ms.
  MUSHROOMS: {
    speed:   { name: 'Hızlı',   color: '#ef4444', duration: 5000, desc: 'Çok hızlı koşarsın' },
    slow:    { name: 'Ağır',    color: '#6366f1', duration: 5000, desc: 'Yavaşlarsın' },
    reverse: { name: 'Ters',    color: '#a855f7', duration: 5000, desc: 'Kontroller ters döner' },
    blind:   { name: 'Kör',     color: '#78716c', duration: 5000, desc: 'Görüşün daralır' },
    ghost:   { name: 'Hayalet', color: '#e2e8f0', duration: 6000, desc: 'Diğerleri seni göremez' },
    dizzy:   { name: 'Sarhoş',  color: '#ec4899', duration: 5000, desc: 'Yalpalayarak yürürsün' },
  },
  SPEED_MULT: 1.7,
  SLOW_MULT: 0.5,
  BLIND_RADIUS: 130,
};

CONSTANTS.mapRadius = function (players) {
  return CONSTANTS.MAP_RADIUS_BASE + CONSTANTS.MAP_RADIUS_PER_PLAYER * players;
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CONSTANTS;
}
