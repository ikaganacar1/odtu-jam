const C = require('../shared/constants');

const MUSHROOM_TYPES = Object.keys(C.MUSHROOMS);

// One round of the mushroom game. The server is authoritative: clients only
// send movement input and "action" presses; the server simulates and
// broadcasts the full state every tick.
class Game {
  constructor(io, playerEntries, onGameEnd) {
    this.io = io;
    this.onGameEnd = onGameEnd;
    this.tickTimer = null;
    this.ended = false;
    this.endsAt = 0;
    this.nextSpawnAt = 0;
    this.spectators = new Set();

    this.mushrooms = new Map(); // id -> { id, type, x, y } (on the ground)
    this.nextMushroomId = 1;

    this.crates = [];           // index = slot
    this.players = new Map();   // socketId -> player
    playerEntries.slice(0, C.MAX_PLAYERS).forEach(([id, { name }], slot) => {
      const pos = C.CRATE_POSITIONS[slot];
      this.crates.push({ slot, ownerId: id, ownerName: name, x: pos.x, y: pos.y, mushrooms: [] });
      this.players.set(id, {
        name, slot,
        x: pos.x, y: pos.y,     // spawn on own crate
        angle: 0, moving: false,
        carrying: null,         // mushroom type or null
        effects: {},            // type -> expiresAt (ms)
        lastActionAt: 0,
      });
    });
  }

  start() {
    const now = Date.now();
    this.endsAt = now + C.GAME_DURATION * 1000;
    this.scheduleSpawn(now);
    this.io.emit('game:start', this.getFullState(now));

    let last = now;
    this.tickTimer = setInterval(() => {
      const t = Date.now();
      this.tick(Math.min((t - last) / 1000, 0.1), t);
      last = t;
    }, C.TICK_INTERVAL);
  }

  tick(dt, now) {
    if (now >= this.nextSpawnAt) {
      this.spawnMushroom();
      this.scheduleSpawn(now);
    }

    const R = C.PLAYER_RADIUS;
    for (const p of this.players.values()) {
      for (const type in p.effects) {
        if (p.effects[type] <= now) delete p.effects[type];
      }
      if (!p.moving) continue;

      let angle = p.angle;
      let speed = C.PLAYER_SPEED;
      if (p.effects.reverse) angle += Math.PI;
      if (p.effects.dizzy) angle += Math.sin(now / 180) * 1.3;
      if (p.effects.speed) speed *= C.SPEED_MULT;
      if (p.effects.slow) speed *= C.SLOW_MULT;

      p.x = clamp(p.x + Math.cos(angle) * speed * dt, R, C.WORLD_WIDTH - R);
      p.y = clamp(p.y + Math.sin(angle) * speed * dt, R, C.WORLD_HEIGHT - R);
    }

    if (now >= this.endsAt) {
      this.endGame('timeout');
      return;
    }
    this.broadcastState(now);
  }

  // --- Mushrooms -----------------------------------------------------------

  scheduleSpawn(now) {
    this.nextSpawnAt = now + C.MUSHROOM_SPAWN_MIN +
      Math.random() * (C.MUSHROOM_SPAWN_MAX - C.MUSHROOM_SPAWN_MIN);
  }

  spawnMushroom() {
    if (this.mushrooms.size >= C.MAX_GROUND_MUSHROOMS) return;
    const margin = 60;
    for (let attempt = 0; attempt < 30; attempt++) {
      const x = margin + Math.random() * (C.WORLD_WIDTH - margin * 2);
      const y = margin + Math.random() * (C.WORLD_HEIGHT - margin * 2);
      const nearCrate = this.crates.some((c) => dist(x, y, c.x, c.y) < C.SPAWN_CRATE_CLEARANCE);
      const nearOther = [...this.mushrooms.values()].some((m) => dist(x, y, m.x, m.y) < 80);
      if (nearCrate || nearOther) continue;
      const type = MUSHROOM_TYPES[Math.floor(Math.random() * MUSHROOM_TYPES.length)];
      this.addGroundMushroom(type, x, y);
      return;
    }
  }

  addGroundMushroom(type, x, y) {
    const id = this.nextMushroomId++;
    this.mushrooms.set(id, { id, type, x, y });
  }

  // Player takes a mushroom onto their back and gets its side effect.
  take(p, type, now) {
    p.carrying = type;
    p.effects[type] = now + C.MUSHROOMS[type].duration;
  }

  // Single action button: deposit / drop / pick up / steal depending on context.
  handleAction(socketId) {
    const p = this.players.get(socketId);
    if (!p || this.ended) return;
    const now = Date.now();
    if (now - p.lastActionAt < C.ACTION_COOLDOWN) return;
    p.lastActionAt = now;

    if (p.carrying) {
      const type = p.carrying;
      const own = this.crates[p.slot];
      p.carrying = null;
      if (dist(p.x, p.y, own.x, own.y) <= C.CRATE_RADIUS) {
        own.mushrooms.push(type);
        this.emitEvent({ kind: 'deposit', by: socketId, name: p.name, slot: p.slot, type, count: own.mushrooms.length });
        if (own.mushrooms.length >= C.WIN_COUNT) this.endGame('win', socketId);
      } else {
        this.addGroundMushroom(type, p.x, p.y);
      }
      return;
    }

    // Pick up the nearest mushroom on the ground
    let best = null;
    let bestDist = C.PLAYER_RADIUS + C.PICKUP_RANGE;
    for (const m of this.mushrooms.values()) {
      const d = dist(p.x, p.y, m.x, m.y);
      if (d <= bestDist) { best = m; bestDist = d; }
    }
    if (best) {
      this.mushrooms.delete(best.id);
      this.take(p, best.type, now);
      return;
    }

    // Steal from another player's crate
    for (const crate of this.crates) {
      if (crate.slot === p.slot || crate.mushrooms.length === 0) continue;
      if (dist(p.x, p.y, crate.x, crate.y) > C.CRATE_RADIUS) continue;
      const type = crate.mushrooms.pop();
      this.take(p, type, now);
      this.emitEvent({
        kind: 'steal', by: socketId, name: p.name, slot: p.slot,
        from: crate.ownerId, fromName: crate.ownerName, fromSlot: crate.slot, type,
      });
      return;
    }
  }

  handleInput(socketId, { angle, moving }) {
    const p = this.players.get(socketId);
    if (!p) return;
    if (Number.isFinite(angle)) p.angle = angle;
    p.moving = !!moving;
  }

  // --- State ---------------------------------------------------------------

  getFullState(now = Date.now()) {
    const players = {};
    for (const [id, p] of this.players) {
      const effects = {};
      for (const type in p.effects) effects[type] = Math.max(0, p.effects[type] - now);
      players[id] = {
        name: p.name, slot: p.slot,
        x: Math.round(p.x), y: Math.round(p.y),
        angle: p.angle, moving: p.moving,
        carrying: p.carrying, effects,
      };
    }
    return {
      players,
      mushrooms: [...this.mushrooms.values()].map((m) => ({ id: m.id, type: m.type, x: Math.round(m.x), y: Math.round(m.y) })),
      crates: this.crates.map((c) => ({ slot: c.slot, ownerId: c.ownerId, ownerName: c.ownerName, x: c.x, y: c.y, mushrooms: c.mushrooms })),
      timer: Math.max(0, Math.ceil((this.endsAt - now) / 1000)),
    };
  }

  broadcastState(now) {
    this.io.emit('game:state', this.getFullState(now));
  }

  emitEvent(event) {
    this.io.emit('game:event', event);
  }

  endGame(reason, winnerId = null) {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.tickTimer);

    const scores = this.crates
      .map((c) => ({ id: c.ownerId, name: c.ownerName, slot: c.slot, count: c.mushrooms.length }))
      .sort((a, b) => b.count - a.count);
    if (!winnerId && reason === 'timeout' && scores.length &&
        (scores.length === 1 || scores[0].count > scores[1].count)) {
      winnerId = scores[0].id;
    }
    const winner = scores.find((s) => s.id === winnerId);
    this.io.emit('game:end', { reason, winnerId, winnerName: winner ? winner.name : null, scores });
    if (this.onGameEnd) this.onGameEnd();
  }

  addSpectator(socketId) { this.spectators.add(socketId); }

  handleDisconnect(socketId) {
    this.spectators.delete(socketId);
    const p = this.players.get(socketId);
    if (!p) return;
    if (p.carrying) this.addGroundMushroom(p.carrying, p.x, p.y);
    this.players.delete(socketId);
    this.emitEvent({ kind: 'left', name: p.name, slot: p.slot });
    // Crate stays on the map (still stealable). Last one standing wins.
    if (this.players.size === 1) this.endGame('abandoned', [...this.players.keys()][0]);
    else if (this.players.size === 0) this.endGame('abandoned');
  }
}

function dist(x1, y1, x2, y2) {
  return Math.hypot(x1 - x2, y1 - y2);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

module.exports = Game;
