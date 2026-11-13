const C = require('../shared/constants');

const MUSHROOM_TYPES = Object.keys(C.MUSHROOMS);

// One round of the mushroom game. The server is authoritative: clients only
// send movement input and "action" presses; the server simulates and
// broadcasts the full state every tick. The map is a circle centered on (0,0).
class Game {
  constructor(io, playerEntries, onGameEnd) {
    this.io = io;
    this.onGameEnd = onGameEnd;
    this.tickTimer = null;
    this.ended = false;
    this.endsAt = 0;
    this.nextSpawnAt = 0;
    this.spectators = new Set();

    const entries = playerEntries.slice(0, C.MAX_PLAYERS);
    this.playerCount = entries.length;
    this.mapRadius = C.mapRadius(this.playerCount);

    this.mushrooms = new Map(); // id -> { id, type, x, y } (on the ground)
    this.nextMushroomId = 1;

    this.crates = [];           // index = slot
    this.players = new Map();   // socketId -> player
    const ring = this.mapRadius * C.CRATE_RING;
    entries.forEach(([id, { name }], slot) => {
      const a = -Math.PI / 2 + (slot / entries.length) * Math.PI * 2;
      const x = Math.cos(a) * ring;
      const y = Math.sin(a) * ring;
      this.crates.push({ slot, ownerId: id, ownerName: name, x, y, mushrooms: [] });
      this.players.set(id, {
        name, slot,
        x, y,                   // spawn on own crate
        angle: 0, moving: false,
        carrying: null,         // mushroom type or null
        effects: {},            // type -> expiresAt (ms)
        lastActionAt: 0,
        tackle: null,           // { target, hits, at } while hitting a carrier
      });
    });
  }

  start() {
    if (this.tickTimer || this.ended) return;
    const now = Date.now();
    this.endsAt = now + C.GAME_DURATION * 1000;
    for (let i = 0; i < Math.ceil(this.playerCount * C.INITIAL_MUSHROOMS_PER_PLAYER); i++) this.spawnMushroom(true);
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
    if (this.ended) return;
    if (now >= this.nextSpawnAt) {
      this.spawnMushroom();
      this.scheduleSpawn(now);
    }

    const limit = this.mapRadius - C.PLAYER_RADIUS;
    for (const p of this.players.values()) {
      for (const type in p.effects) {
        if (p.effects[type] <= now) delete p.effects[type];
      }
      if (p.tackle && now - p.tackle.at > C.TACKLE_WINDOW) p.tackle = null;
      if (!p.moving) continue;

      let angle = p.angle;
      let speed = C.PLAYER_SPEED;
      if (p.effects.reverse) angle += Math.PI;
      if (p.effects.dizzy) angle += Math.sin(now / 180) * 1.3;
      if (p.effects.speed) speed *= C.SPEED_MULT;
      if (p.effects.slow) speed *= C.SLOW_MULT;

      p.x += Math.cos(angle) * speed * dt;
      p.y += Math.sin(angle) * speed * dt;
      const d = Math.hypot(p.x, p.y);
      if (d > limit) {
        p.x *= limit / d;
        p.y *= limit / d;
      }
    }

    if (now >= this.endsAt) {
      this.endGame('timeout');
      return;
    }
    this.broadcastState(now);
  }

  // --- Mushrooms -----------------------------------------------------------

  scheduleSpawn(now) {
    const base = clamp(C.SPAWN_FACTOR / Math.pow(this.playerCount, C.SPAWN_EXP), C.SPAWN_INTERVAL_MIN, C.SPAWN_INTERVAL_MAX);
    const jitter = 0.7 + Math.random() * 0.6;
    this.nextSpawnAt = now + base * jitter * 1000;
  }

  spawnMushroom(force) {
    const cap = Math.ceil(this.playerCount * C.MAX_GROUND_PER_PLAYER) + 1;
    if (!force && this.mushrooms.size >= cap) return;
    const maxR = this.mapRadius - 80;
    for (let attempt = 0; attempt < 40; attempt++) {
      const r = Math.sqrt(Math.random()) * maxR;
      const a = Math.random() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      const nearCrate = this.crates.some((c) => dist(x, y, c.x, c.y) < C.SPAWN_CRATE_CLEARANCE);
      const nearOther = [...this.mushrooms.values()].some((m) => dist(x, y, m.x, m.y) < 120);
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
    p.tackle = null;
    p.effects[type] = now + C.MUSHROOMS[type].duration;
  }

  // Single action button. Carrying: deposit into the crate you're standing
  // in (yours or someone else's) or drop on the ground. Empty-handed: pick up
  // from the ground, hit a nearby carrier (TACKLE_HITS hits snatch it), or
  // steal from someone else's crate.
  handleAction(socketId) {
    const p = this.players.get(socketId);
    if (!p || this.ended) return;
    const now = Date.now();
    if (now - p.lastActionAt < C.ACTION_COOLDOWN) return;
    p.lastActionAt = now;

    if (p.carrying) {
      const type = p.carrying;
      const crate = this.crateAt(p);
      p.carrying = null;
      if (crate) {
        crate.mushrooms.push(type);
        this.emitEvent({
          kind: 'deposit', by: socketId, name: p.name, slot: p.slot, type,
          to: crate.ownerId, toName: crate.ownerName, toSlot: crate.slot, count: crate.mushrooms.length,
        });
        if (crate.mushrooms.length >= C.WIN_COUNT) this.endGame('win', crate.ownerId);
      } else {
        this.addGroundMushroom(type, p.x, p.y);
      }
      return;
    }

    // 1. Pick up the nearest mushroom on the ground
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

    // 2. Hit the nearest player carrying a mushroom
    let target = null;
    let targetId = null;
    let targetDist = C.TACKLE_RANGE;
    for (const [id, o] of this.players) {
      if (id === socketId || !o.carrying) continue;
      const d = dist(p.x, p.y, o.x, o.y);
      if (d <= targetDist) { target = o; targetId = id; targetDist = d; }
    }
    if (target) {
      if (!p.tackle || p.tackle.target !== targetId) p.tackle = { target: targetId, hits: 0, at: now };
      p.tackle.hits++;
      p.tackle.at = now;
      const hits = p.tackle.hits;
      if (hits >= C.TACKLE_HITS) {
        const type = target.carrying;
        target.carrying = null;
        this.take(p, type, now);
        this.emitEvent({
          kind: 'snatch', by: socketId, name: p.name, slot: p.slot,
          target: targetId, targetName: target.name, targetSlot: target.slot, type,
        });
      } else {
        this.emitEvent({ kind: 'hit', by: socketId, target: targetId, hits, x: Math.round(target.x), y: Math.round(target.y) });
      }
      return;
    }

    // 3. Steal from someone else's crate
    const crate = this.crateAt(p);
    if (crate && crate.slot !== p.slot && crate.mushrooms.length) {
      const type = crate.mushrooms.pop();
      this.take(p, type, now);
      this.emitEvent({
        kind: 'steal', by: socketId, name: p.name, slot: p.slot,
        from: crate.ownerId, fromName: crate.ownerName, fromSlot: crate.slot, type,
      });
    }
  }

  // The crate whose zone the player stands in (crates never overlap).
  crateAt(p) {
    return this.crates.find((c) => dist(p.x, p.y, c.x, c.y) <= C.CRATE_RADIUS) || null;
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
        tackle: p.tackle ? { target: p.tackle.target, hits: p.tackle.hits } : null,
      };
    }
    return {
      mapRadius: this.mapRadius,
      players,
      mushrooms: [...this.mushrooms.values()].map((m) => ({ id: m.id, type: m.type, x: Math.round(m.x), y: Math.round(m.y) })),
      crates: this.crates.map((c) => ({
        slot: c.slot, ownerId: c.ownerId, ownerName: c.ownerName,
        x: Math.round(c.x), y: Math.round(c.y), mushrooms: c.mushrooms,
      })),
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
