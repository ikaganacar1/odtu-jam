// Shared between server (require) and client (<script>) — keep it plain JS.
const CONSTANTS = {
  // World is 16:9 and always fully visible (scaled to fit the landscape screen)
  WORLD_WIDTH: 1280,
  WORLD_HEIGHT: 720,
  TICK_RATE: 20,          // server simulation ticks per second
  TICK_INTERVAL: 50,      // ms, = 1000 / TICK_RATE
  PLAYER_SPEED: 230,      // world units per second
  PLAYER_RADIUS: 24,
  GAME_DURATION: 300,     // seconds; if nobody reaches WIN_COUNT, most mushrooms wins
  START_DELAY: 3,         // lobby countdown seconds once everyone is ready
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 4,
  NAME_MAX_LENGTH: 16,

  // Crates — one per player slot. Slot order puts 2 players on opposite corners.
  CRATE_RADIUS: 70,       // interaction radius around crate center
  CRATE_POSITIONS: [
    { x: 150, y: 150 },
    { x: 1130, y: 570 },
    { x: 1130, y: 150 },
    { x: 150, y: 570 },
  ],
  PLAYER_COLORS: ['#3b82f6', '#f97316', '#facc15', '#14b8a6'],
  WIN_COUNT: 5,

  // Mushrooms
  PICKUP_RANGE: 45,             // distance from player edge to mushroom center
  ACTION_COOLDOWN: 250,         // ms between action presses
  MUSHROOM_SPAWN_MIN: 1500,     // ms
  MUSHROOM_SPAWN_MAX: 4000,     // ms
  MAX_GROUND_MUSHROOMS: 6,
  SPAWN_CRATE_CLEARANCE: 170,   // don't spawn mushrooms this close to a crate

  // Each mushroom type applies its effect to whoever picks it up (from the
  // ground or stolen from a crate) for `duration` ms.
  MUSHROOMS: {
    speed:   { name: 'Hızlı',   color: '#ef4444', duration: 5000, desc: 'Çok hızlı koşarsın' },
    slow:    { name: 'Ağır',    color: '#6366f1', duration: 5000, desc: 'Yavaşlarsın' },
    reverse: { name: 'Ters',    color: '#a855f7', duration: 5000, desc: 'Kontroller ters döner' },
    blind:   { name: 'Kör',     color: '#78716c', duration: 5000, desc: 'Etrafını göremezsin' },
    ghost:   { name: 'Hayalet', color: '#e2e8f0', duration: 6000, desc: 'Diğerleri seni göremez' },
    dizzy:   { name: 'Sarhoş',  color: '#ec4899', duration: 5000, desc: 'Yalpalayarak yürürsün' },
  },
  SPEED_MULT: 1.8,
  SLOW_MULT: 0.45,
  BLIND_RADIUS: 110,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CONSTANTS;
}
