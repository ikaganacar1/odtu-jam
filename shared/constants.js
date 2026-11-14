// Shared between server (require) and client (<script>) — keep it plain JS.
const CONSTANTS = {
  // Round map centered at (0,0). Radius grows with player count so 2 players
  // aren't lost in a huge field and 10 players aren't crammed.
  MAP_RADIUS_BASE: 650,
  MAP_RADIUS_PER_PLAYER: 95,   // radius = BASE + PER_PLAYER * players
  CRATE_RING: 0.72,            // crates sit on a ring at this fraction of the radius
  CAMERA_VIEW_HEIGHT: 800,     // world units shown vertically on screen

  TICK_RATE: 20,               // server simulation ticks per second
  TICK_INTERVAL: 50,           // ms, = 1000 / TICK_RATE
  PLAYER_SPEED: 260,           // world units per second
  PLAYER_RADIUS: 24,
  ACCEL_TIME: 0.08,            // s: walking speed eases in/out over roughly this long
  GAME_DURATION: 180,          // seconds; if nobody reaches the win count, most mushrooms wins
  START_DELAY: 3,              // lobby countdown seconds once everyone is ready
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 10,
  NAME_MAX_LENGTH: 16,
  // Lobby admins: one of these names (case-insensitive) AND the admin password
  // (server-side, ADMIN_PASSWORD env, see server/index.js). Admins can kick
  // players and move them to / from spectators.
  ADMIN_NAMES: ['ika', 'ika1', 'ika2'],

  CRATE_RADIUS: 75,            // interaction radius around crate center
  PLAYER_COLORS: [
    '#3b82f6', '#f97316', '#facc15', '#14b8a6', '#ef4444',
    '#a3e635', '#e879f9', '#f8fafc', '#22d3ee', '#fb7185',
  ],
  WIN_COUNT: 5,

  // Team mode (default): two teams, one shared crate each. Players pick a
  // team in the lobby; players left on "auto" fill the smaller team.
  TEAM_MIN_PLAYERS: 2,         // each team needs at least one player
  TEAMS: [
    { name: 'Kırmızı', color: '#ef4444' },
    { name: 'Mavi', color: '#3b82f6' },
  ],
  // Team win count = TEAM_WIN_BASE + TEAM_WIN_PER_PLAYER * (team size - 1)
  TEAM_WIN_BASE: 5,
  TEAM_WIN_PER_PLAYER: 2,

  // Actions
  PICKUP_RANGE: 45,            // distance from player edge to mushroom center
  ACTION_COOLDOWN: 200,        // ms between action presses
  // Client prediction: how the server catches up after a network stall
  INPUT_BUDGET_MAX: 1.5,       // s of movement time the server may owe a player after a stall
  INPUT_CATCHUP: 3,            // a lagging input queue drains up to this many times real time
  MAX_PENDING_ACTIONS: 3,      // action presses waiting for the movement they were sent after
  ACTION_MAX_WAIT: 2000,       // ms; after this a waiting press runs at the current position (never dropped)
  TACKLE_RANGE: 80,            // center-to-center distance to hit a carrier
  TACKLE_HITS: 3,              // hits needed to snatch a carried mushroom
  TACKLE_DECAY: 1000,          // ms without a hit before the counter drops by one (2 → 1 → 0)
  HOOK_PULL: 45,               // each hit yanks the carrier this far toward the hitter
  SNATCH_STUN: 1500,           // ms the victim is stunned after their mushroom is snatched

  // Dash (empty-handed only): short burst; ramming an enemy stuns them
  DASH_SPEED: 1300,            // world units per second during the dash
  DASH_TIME: 180,              // ms
  DASH_COOLDOWN: 2500,         // ms
  DASH_STUN: 1300,             // ms the rammed player is stunned
  DASH_KNOCKBACK: 90,          // the rammed player is pushed this far along the dash
  DASH_KNOCKBACK_DEFENDER: 220,// ...and this far if they were defending their own crate
  DASH_TACKLE_HITS: 1,         // ramming a carrier counts as this many tackle hits

  // Reconnect: a player who drops mid-round keeps their spot this long (s)
  RECONNECT_WINDOW: 30,

  // Map features
  BUSH_COUNT_PER_1000R: 6,     // bushes = round(radius / 1000 * this)
  BUSH_RADIUS: [70, 100],
  BUSH_REVEAL: 110,            // enemies closer than this can still see you in a bush
  MUD_COUNT_PER_1000R: 3,
  MUD_RADIUS: [110, 160],
  MUD_MULT: 0.5,               // speed multiplier in mud
  HOT_RADIUS: 190,             // mushroom hotspot in the center of the map
  HOT_FACTOR: 36,              // seconds between hotspot spawns = HOT_FACTOR / sqrt(players)
  HOT_MAX: 2,                  // max mushrooms waiting inside the hotspot

  // Mushroom spawning — tuned (bot sim) so a round lasts ~2-3 minutes and
  // ground mushrooms are scarce enough that stealing pays off.
  // Interval between spawns = SPAWN_FACTOR / players^SPAWN_EXP seconds, clamped, ±30% jitter.
  SPAWN_FACTOR: 64,
  SPAWN_EXP: 0.75,             // <1: more players → more mushrooms, but less per player
  SPAWN_INTERVAL_MIN: 4,       // seconds
  SPAWN_INTERVAL_MAX: 24,      // seconds
  INITIAL_MUSHROOMS_PER_PLAYER: 0.5,
  MAX_GROUND_PER_PLAYER: 0.6,  // ground cap = ceil(players * this) + 1 (hotspot not counted)
  SPAWN_CRATE_CLEARANCE: 230,  // don't spawn mushrooms this close to a crate
  RUSH_SECONDS: 30,            // last N seconds: mushroom rain
  RUSH_MULT: 2,                // spawn rate multiplier during the rush

  // Each mushroom's side effect applies to whoever is carrying it (picked up
  // from the ground, a crate, or snatched) and stops as soon as it leaves their back.
  MUSHROOMS: {
    // colors match the artwork in client/assets/mushroom-<type>.webp
    speed:   { name: 'Hızlı',   color: '#dd7f24', desc: 'Çok hızlı koşarsın' },
    slow:    { name: 'Ağır',    color: '#8a55b8', desc: 'Yavaşlarsın' },
    reverse: { name: 'Ters',    color: '#f2a20c', desc: 'Kontroller ters döner' },
    blind:   { name: 'Kör',     color: '#13908f', desc: 'Görüşün daralır' },
    ghost:   { name: 'Hayalet', color: '#f0c3be', desc: 'Diğerleri seni göremez' },
    dizzy:   { name: 'Sarhoş',  color: '#d94fd0', desc: 'Yalpalayarak yürürsün' },
  },
  SPEED_MULT: 1.7,
  SLOW_MULT: 0.5,
  BLIND_RADIUS: 130,
};

CONSTANTS.mapRadius = function (players) {
  return CONSTANTS.MAP_RADIUS_BASE + CONSTANTS.MAP_RADIUS_PER_PLAYER * players;
};

// Team mode: total mushrooms that can exist at once (ground + carried + crates).
// teams × win − 1, e.g. 13 when 7 wins: a team must hold the majority to win.
CONSTANTS.teamMushroomCap = function (winCount) {
  return CONSTANTS.TEAMS.length * winCount - 1;
};

// Round settings an admin can change in the lobby (defaults = the values above).
// Each: key, Turkish label, min, max, step, default.
CONSTANTS.SETTINGS = [
  { key: 'duration', label: 'Oyun süresi (sn)', min: 60, max: 600, step: 30, def: CONSTANTS.GAME_DURATION },
  { key: 'winCount', label: 'Kazanma sayısı (herkes tek)', min: 2, max: 15, step: 1, def: CONSTANTS.WIN_COUNT },
  { key: 'teamWinBase', label: 'Takım kazanma tabanı', min: 2, max: 20, step: 1, def: CONSTANTS.TEAM_WIN_BASE },
  { key: 'teamWinPerPlayer', label: 'Takım: oyuncu başına ek', min: 0, max: 5, step: 1, def: CONSTANTS.TEAM_WIN_PER_PLAYER },
  { key: 'spawnRate', label: 'Mantar çıkma hızı (×)', min: 0.5, max: 3, step: 0.25, def: 1 },
  { key: 'rotTime', label: 'Mantar bozulma (sn, 0 = kapalı)', min: 0, max: 60, step: 5, def: 20 },
  { key: 'dashCooldown', label: 'Dash bekleme (sn)', min: 0.5, max: 6, step: 0.5, def: CONSTANTS.DASH_COOLDOWN / 1000 },
  { key: 'tackleHits', label: 'Kapmak için vuruş', min: 1, max: 5, step: 1, def: CONSTANTS.TACKLE_HITS },
];

CONSTANTS.defaultSettings = function () {
  var out = {};
  CONSTANTS.SETTINGS.forEach(function (d) { out[d.key] = d.def; });
  return out;
};

// Fill missing keys with defaults; clamp + snap to step; ignore unknown keys.
CONSTANTS.cleanSettings = function (input) {
  var out = CONSTANTS.defaultSettings();
  if (!input || typeof input !== 'object') return out;
  CONSTANTS.SETTINGS.forEach(function (d) {
    var v = Number(input[d.key]);
    if (!isFinite(v)) return;
    v = Math.min(d.max, Math.max(d.min, v));
    v = Math.round((v - d.min) / d.step) * d.step + d.min;
    out[d.key] = Math.round(v * 100) / 100;
  });
  return out;
};

CONSTANTS.isAdminName = function (name) {
  // Turkish-aware: İka / IKA / ıka all count as "ika"
  var n = String(name || '').trim().toLocaleLowerCase('tr').replace(/ı/g, 'i');
  return CONSTANTS.ADMIN_NAMES.indexOf(n) >= 0;
};

CONSTANTS.teamWinCount = function (teamSize) {
  return CONSTANTS.TEAM_WIN_BASE + CONSTANTS.TEAM_WIN_PER_PLAYER * Math.max(0, teamSize - 1);
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CONSTANTS;
}
