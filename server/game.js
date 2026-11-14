const C = require('../shared/constants');
const Movement = require('../shared/movement');
const { randomUUID } = require('crypto');

const MUSHROOM_TYPES = Object.keys(C.MUSHROOMS);
const STAT_KEYS = ['deposits', 'gifts', 'steals', 'snatches', 'snatched', 'hits', 'dashHits', 'stunned', 'pickups', 'distance'];

// One round of the mushroom game. The server is authoritative: clients only
// send movement input, "action" and "dash" presses; the server simulates and
// broadcasts the full state every tick. The map is a circle centered on (0,0).
//
// "Sides" own the crates: in free-for-all every player is their own side, in
// team mode each team is a side with one shared crate.
class Game {
  constructor(io, playerEntries, onGameEnd, options = {}) {
    this.io = io;
    this.onGameEnd = onGameEnd;
    this.tickTimer = null;
    this.ended = false;
    this.endsAt = 0;
    this.nextSpawnAt = 0;
    this.nextHotAt = 0;
    this.rushAnnounced = false;
    this.spectators = new Set();
    this.roundId = randomUUID();

    // round settings (admin-editable in the lobby; defaults from constants)
    this.cfg = C.cleanSettings(options.settings);

    const entries = playerEntries.slice(0, C.MAX_PLAYERS);
    this.playerCount = entries.length;
    this.mode = options.mode === 'teams' && entries.length >= C.TEAM_MIN_PLAYERS ? 'teams' : 'ffa';
    this.mapRadius = C.mapRadius(this.playerCount);

    this.mushrooms = new Map(); // id -> { id, type, x, y, hot } (on the ground)
    this.nextMushroomId = 1;

    // sides / crates
    const sideCount = this.mode === 'teams' ? C.TEAMS.length : entries.length;
    const ring = this.mapRadius * C.CRATE_RING;
    this.crates = [];
    for (let side = 0; side < sideCount; side++) {
      const a = -Math.PI / 2 + (side / sideCount) * Math.PI * 2;
      const team = this.mode === 'teams' ? C.TEAMS[side] : null;
      this.crates.push({
        side,
        name: team ? team.name : entries[side][1].name,
        color: team ? team.color : C.PLAYER_COLORS[side],
        x: Math.cos(a) * ring, y: Math.sin(a) * ring,
        members: [], mushrooms: [],
      });
    }

    this.players = new Map();   // socketId -> player
    this.stats = new Map();     // socketId -> { name, slot, side, ...counters } (kept after disconnect)
    entries.forEach(([id, { name, team, token }], slot) => {
      const side = this.mode === 'teams'
        ? (team === 0 || team === 1 ? team : slot % C.TEAMS.length)
        : slot;
      const crate = this.crates[side];
      crate.members.push(id);
      // spread teammates around their crate
      const k = crate.members.length - 1;
      const off = this.mode === 'teams' ? 40 : 0;
      this.players.set(id, {
        name, slot, side,
        token: typeof token === 'string' ? token : null,   // lets a dropped player rejoin
        awayUntil: 0,           // > 0 while disconnected and waiting for a rejoin
        x: crate.x + Math.cos(k * 2.4) * off * (k ? 1 : 0),
        y: crate.y + Math.sin(k * 2.4) * off * (k ? 1 : 0),
        angle: 0, facing: Math.PI / 2, moving: false,
        vx: 0, vy: 0,           // walking velocity (eased toward the input direction)
        carrying: null,         // mushroom type or null
        lastActionAt: 0,
        tackle: null,           // { target, hits, at } while hitting a carrier
        stunUntil: 0,
        dashStartedAt: 0, dashUntil: 0, dashAngle: 0, dashReadyAt: 0, dashHit: false,
        inBush: false,
        inputSeq: 0, receivedInputSeq: 0, inputQueue: [], inputBudget: 0,
        predicting: false, intent: null, pendingActions: [],
      });
      const s = { name, slot, side };
      for (const key of STAT_KEYS) s[key] = 0;
      this.stats.set(id, s);
    });
    this.winCount = this.mode === 'teams'
      ? this.cfg.teamWinBase + this.cfg.teamWinPerPlayer * Math.max(0, Math.max(...this.crates.map((c) => c.members.length)) - 1)
      : this.cfg.winCount;
    // team mode: at most (teams × win − 1) mushrooms ever exist at once — 13 when 7 wins
    this.mushroomCap = this.mode === 'teams' ? C.teamMushroomCap(this.winCount) : null;

    this.bushes = [];
    this.muds = [];
    this.generateTerrain();
  }

  // --- Setup -----------------------------------------------------------------

  generateTerrain() {
    const R = this.mapRadius;
    const place = (count, [rMin, rMax], list) => {
      for (let i = 0, tries = 0; i < count && tries < 400; tries++) {
        const r = rMin + Math.random() * (rMax - rMin);
        const d = Math.sqrt(Math.random()) * (R - r - 40);
        const a = Math.random() * Math.PI * 2;
        const x = Math.cos(a) * d, y = Math.sin(a) * d;
        if (Math.hypot(x, y) < C.HOT_RADIUS + r + 40) continue;
        if (this.crates.some((c) => dist(x, y, c.x, c.y) < C.CRATE_RADIUS + r + 70)) continue;
        if ([...this.bushes, ...this.muds].some((o) => dist(x, y, o.x, o.y) < o.r + r + 30)) continue;
        list.push({ x: Math.round(x), y: Math.round(y), r: Math.round(r) });
        i++;
      }
    };
    place(Math.round(R / 1000 * C.BUSH_COUNT_PER_1000R), C.BUSH_RADIUS, this.bushes);
    place(Math.round(R / 1000 * C.MUD_COUNT_PER_1000R), C.MUD_RADIUS, this.muds);
  }

  start() {
    if (this.tickTimer || this.ended) return;
    const now = Date.now();
    this.endsAt = now + this.cfg.duration * 1000;
    for (let i = 0; i < Math.ceil(this.playerCount * C.INITIAL_MUSHROOMS_PER_PLAYER); i++) this.spawnMushroom(true);
    this.scheduleSpawn(now);
    this.nextHotAt = now + this.hotInterval() * 1000;
    this.io.emit('game:start', this.getFullState(now));

    let last = now;
    this.tickTimer = setInterval(() => {
      const t = Date.now();
      this.tick(Math.min((t - last) / 1000, 0.1), t);
      last = t;
    }, C.TICK_INTERVAL);
  }

  hotInterval() {
    return C.HOT_FACTOR / Math.sqrt(this.playerCount) / this.cfg.spawnRate;
  }

  isRush(now) {
    return this.endsAt - now <= C.RUSH_SECONDS * 1000;
  }

  // --- Simulation ------------------------------------------------------------

  tick(dt, now) {
    if (this.ended) return;
    if (this.endsAt && now >= this.endsAt) { this.endGame('timeout'); return; }
    if (this.isRush(now) && !this.rushAnnounced) {
      this.rushAnnounced = true;
      this.emitEvent({ kind: 'rush' });
    }
    if (now >= this.nextSpawnAt) {
      this.spawnMushroom();
      this.scheduleSpawn(now);
    }
    // mushrooms left on the ground too long rot away
    if (this.cfg.rotTime > 0) {
      const rotMs = this.cfg.rotTime * 1000;
      for (const m of this.mushrooms.values()) {
        if (now - m.born < rotMs) continue;
        this.mushrooms.delete(m.id);
        this.emitEvent({ kind: 'rot', type: m.type, x: Math.round(m.x), y: Math.round(m.y) });
      }
    }
    if (now >= this.nextHotAt) {
      this.spawnHotMushroom();
      this.nextHotAt = now + this.hotInterval() * 1000 / (this.isRush(now) ? C.RUSH_MULT : 1);
    }

    for (const [id, p] of this.players) {
      if (p.awayUntil && now >= p.awayUntil) this.removePlayer(id);
    }
    if (this.ended) return;

    const actions = [];
    for (const [id, p] of this.players) {
      // a press whose movement never arrived still happens (at the current position)
      while (p.pendingActions.length && now - p.pendingActions[0].at > C.ACTION_MAX_WAIT) {
        p.pendingActions.shift();
        this.handleAction(id, undefined, actions, true);
        if (this.ended) return;
      }
      // tackle counter decays one hit at a time
      if (p.tackle && now - p.tackle.at >= C.TACKLE_DECAY) {
        p.tackle.hits--;
        p.tackle.at = now;
        if (p.tackle.hits <= 0) p.tackle = null;
      }

      const ox = p.x, oy = p.y;
      const dashDt = Movement.dash(p, now - dt * 1000, now, this);
      if (dashDt && !p.dashHit) this.checkDashHit(id, p, now, ox, oy);
      if (p.predicting) {
        // Movement time is granted by the server clock, never by message count.
        // Time that passed while nothing arrived (a network stall) is owed, up to
        // INPUT_BUDGET_MAX, and a backlog drains at up to INPUT_CATCHUP x real
        // time, so one hiccup no longer leaves this player permanently behind.
        const STEP = Movement.STEP_MS / 1000;
        p.inputBudget = Math.min(C.INPUT_BUDGET_MAX, p.inputBudget + dt);
        const count = Math.min(p.inputQueue.length,
          Math.floor((p.inputBudget + 1e-9) / STEP),
          Math.max(1, Math.floor((dt * C.INPUT_CATCHUP + 1e-9) / STEP)));
        for (let i = 0; i < count; i++) {
          const command = p.inputQueue.shift();
          p.angle = command.angle; p.moving = command.moving;
          p.inputSeq = command.seq;
          p.inputBudget -= Movement.STEP_MS / 1000;
          if (!dashDt) Movement.step(p, command, Movement.STEP_MS / 1000,
            now - (count - i - 1) * Movement.STEP_MS, this);
          while (p.pendingActions.length && p.inputSeq >= p.pendingActions[0].seq) {
            p.pendingActions.shift();
            this.handleAction(id, undefined, actions, true);
            if (this.ended) return;
          }
        }
      }
      if (!p.predicting || dashDt) Movement.step(p, p, Math.max(0, dt - dashDt), now, this);
      this.stats.get(id).distance += Math.hypot(p.x - ox, p.y - oy);
      p.inBush = this.bushes.some((b) => dist(p.x, p.y, b.x, b.y) < b.r);
    }

    // Resolve player-dependent interactions after everybody moved.
    for (const action of actions) {
      this.interact(action.id, Date.now(), action);
      if (this.ended) return;
    }
    this.broadcastState(now);
  }

  // Swept check along this tick's dash segment (ox,oy) → (p.x,p.y): one tick of
  // dash moves farther than the hit radius, so an endpoint check could tunnel.
  checkDashHit(id, p, now, ox, oy) {
    let target = null, first = Infinity;
    for (const [oid, o] of this.players) {
      if (oid === id || !this.isEnemy(p, o) || now < o.stunUntil) continue;
      const entry = segmentHit(ox, oy, p.x, p.y, o.x, o.y, C.PLAYER_RADIUS * 2 + 6);
      if (entry < first) { first = entry; target = [oid, o]; }
    }
    if (target) {
      const [oid, o] = target;
      p.x = ox + (p.x - ox) * first;
      p.y = oy + (p.y - oy) * first;
      this.stun(o, now + C.DASH_STUN);
      p.dashHit = true;
      p.dashUntil = now;            // stop on impact
      // knock the target back along the dash; defenders standing in their own
      // crate get knocked much farther (out of the zone)
      const own = this.crates[o.side];
      const defending = own && dist(o.x, o.y, own.x, own.y) <= C.CRATE_RADIUS;
      const push = defending ? C.DASH_KNOCKBACK_DEFENDER : C.DASH_KNOCKBACK;
      o.x += Math.cos(p.dashAngle) * push;
      o.y += Math.sin(p.dashAngle) * push;
      const limit = this.mapRadius - C.PLAYER_RADIUS;
      const d = Math.hypot(o.x, o.y);
      if (d > limit) { o.x *= limit / d; o.y *= limit / d; }
      // ramming a carrier counts as a tackle hit (then fewer presses snatch it)
      let hits = 0;
      if (o.carrying) {
        p.tackle = { target: oid, hits: C.DASH_TACKLE_HITS, at: now };
        hits = p.tackle.hits;
      }
      this.stats.get(id).dashHits++;
      this.stats.get(oid).stunned++;
      this.emitEvent({ kind: 'dashHit', by: id, target: oid, x: Math.round(o.x), y: Math.round(o.y), defending, hits });
      return;
    }
  }

  // Stun also cancels an in-progress dash so a stunned player can't keep ramming.
  stun(o, until) {
    o.stunUntil = until;
    o.tackle = null;
    o.dashUntil = 0;
  }

  isEnemy(a, b) {
    return a.side !== b.side;
  }

  // --- Mushrooms -----------------------------------------------------------

  scheduleSpawn(now) {
    const base = clamp(C.SPAWN_FACTOR / Math.pow(this.playerCount, C.SPAWN_EXP), C.SPAWN_INTERVAL_MIN, C.SPAWN_INTERVAL_MAX) / this.cfg.spawnRate;
    const jitter = 0.7 + Math.random() * 0.6;
    const rush = this.isRush(now) ? C.RUSH_MULT : 1;
    this.nextSpawnAt = now + base * jitter * 1000 / rush;
  }

  // Every mushroom that exists right now: on the ground, on a back, in a crate.
  totalMushrooms() {
    let n = this.mushrooms.size;
    for (const p of this.players.values()) if (p.carrying) n++;
    for (const c of this.crates) n += c.mushrooms.length;
    return n;
  }

  // Team mode caps how many mushrooms can ever exist at once (no new ones once
  // reached), so a team has to take the majority from the other side.
  capReached() {
    return this.mushroomCap !== null && this.totalMushrooms() >= this.mushroomCap;
  }

  spawnMushroom(force) {
    if (this.capReached()) return;
    const ground = [...this.mushrooms.values()].filter((m) => !m.hot).length;
    const cap = Math.ceil(this.playerCount * C.MAX_GROUND_PER_PLAYER) + 1;
    if (!force && ground >= cap) return;
    const maxR = this.mapRadius - 80;
    for (let attempt = 0; attempt < 40; attempt++) {
      const r = Math.sqrt(Math.random()) * maxR;
      const a = Math.random() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (r < C.HOT_RADIUS + 40) continue;
      const nearCrate = this.crates.some((c) => dist(x, y, c.x, c.y) < C.SPAWN_CRATE_CLEARANCE);
      const nearOther = [...this.mushrooms.values()].some((m) => dist(x, y, m.x, m.y) < 120);
      if (nearCrate || nearOther) continue;
      this.addGroundMushroom(randomType(), x, y);
      this.emitEvent({ kind: 'spawn', x: Math.round(x), y: Math.round(y) });
      return;
    }
  }

  spawnHotMushroom() {
    if (this.capReached()) return;
    const inside = [...this.mushrooms.values()].filter((m) => Math.hypot(m.x, m.y) < C.HOT_RADIUS).length;
    if (inside >= C.HOT_MAX) return;
    const r = Math.sqrt(Math.random()) * (C.HOT_RADIUS - 40);
    const a = Math.random() * Math.PI * 2;
    this.addGroundMushroom(randomType(), Math.cos(a) * r, Math.sin(a) * r, true);
    this.emitEvent({ kind: 'spawn', x: Math.round(Math.cos(a) * r), y: Math.round(Math.sin(a) * r), hot: true });
    this.emitEvent({ kind: 'hot' });
  }

  addGroundMushroom(type, x, y, hot = false) {
    const id = this.nextMushroomId++;
    this.mushrooms.set(id, { id, type, x, y, hot, born: Date.now() });
  }

  // Player takes a mushroom onto their back; its side effect is active while carried.
  take(p, type) {
    p.carrying = type;
    p.tackle = null;
    p.dashUntil = 0;
  }

  // Single action button. Carrying: deposit into the crate you're standing
  // in (yours or someone else's) or drop on the ground. Empty-handed: pick up
  // from the ground, hit a nearby enemy carrier (TACKLE_HITS hits snatch it),
  // or steal from an enemy crate that nobody is defending.
  // `queued` = a press accepted earlier that is now being executed (its
  // cooldown was checked when it was pressed).
  handleAction(socketId, inputSeq, afterMovement, queued) {
    const p = this.players.get(socketId);
    if (!p || this.ended) return;
    const now = Date.now();
    if (this.endsAt && now >= this.endsAt) { this.endGame('timeout'); return; }
    if (now < p.stunUntil) return;
    if (!queued) {
      if (now - p.lastActionAt < C.ACTION_COOLDOWN) return;
      if (inputSeq !== undefined) {
        if (!Number.isSafeInteger(inputSeq) || inputSeq < 0 || inputSeq > p.receivedInputSeq) return;
        // Wait for the movement this press was sent after; presses stay in order.
        if (inputSeq > p.inputSeq || p.pendingActions.length) {
          if (p.pendingActions.length >= C.MAX_PENDING_ACTIONS) return;
          const last = p.pendingActions[p.pendingActions.length - 1];
          p.pendingActions.push({ seq: Math.max(inputSeq, last ? last.seq : 0), at: now });
          p.lastActionAt = now;
          return;
        }
      }
      p.lastActionAt = now;
    }
    const st = this.stats.get(socketId);

    if (p.carrying) {
      const type = p.carrying;
      const crate = this.crateAt(p);
      p.carrying = null;
      if (crate) {
        crate.mushrooms.push(type);
        const own = crate.side === p.side;
        if (own) st.deposits++; else st.gifts++;
        this.emitEvent({
          kind: 'deposit', by: socketId, name: p.name, slot: p.slot, type, own,
          toSide: crate.side, toName: crate.name, count: crate.mushrooms.length,
        });
        if (crate.mushrooms.length >= this.winCount) this.endGame('win', crate.side);
      } else {
        this.addGroundMushroom(type, p.x, p.y);
        this.emitEvent({ kind: 'drop', by: socketId, type, x: Math.round(p.x), y: Math.round(p.y) });
      }
      return;
    }

    // 1. Pick up the nearest mushroom on the ground
    let best = null;
    let bestDist = C.PLAYER_RADIUS + C.PICKUP_RANGE;
    for (const m of this.mushrooms.values()) {
      if (this.cfg.rotTime > 0 && now - m.born >= this.cfg.rotTime * 1000) continue;
      const d = dist(p.x, p.y, m.x, m.y);
      if (d <= bestDist) { best = m; bestDist = d; }
    }
    if (best) {
      this.mushrooms.delete(best.id);
      this.emitEvent({ kind: 'pickup', by: socketId, type: best.type, x: Math.round(best.x), y: Math.round(best.y) });
      this.take(p, best.type);
      st.pickups++;
      return;
    }

    if (afterMovement) afterMovement.push({ id: socketId, x: p.x, y: p.y });
    else this.interact(socketId, now, p);
  }

  interact(socketId, now, from) {
    const p = this.players.get(socketId);
    if (!p || this.ended || now < p.stunUntil) return;
    if (this.endsAt && now >= this.endsAt) { this.endGame('timeout'); return; }
    const st = this.stats.get(socketId);
    // 2. Hit the nearest enemy carrying a mushroom (hook pull on every hit)
    let target = null;
    let targetId = null;
    let targetDist = C.TACKLE_RANGE;
    for (const [id, o] of this.players) {
      if (id === socketId || !o.carrying || !this.isEnemy(p, o)) continue;
      const d = dist(from.x, from.y, o.x, o.y);
      if (d <= targetDist) { target = o; targetId = id; targetDist = d; }
    }
    if (target) {
      if (!p.tackle || p.tackle.target !== targetId) p.tackle = { target: targetId, hits: 0, at: now };
      p.tackle.hits++;
      p.tackle.at = now;
      st.hits++;
      const hits = p.tackle.hits;
      if (hits >= this.cfg.tackleHits) {
        const type = target.carrying;
        target.carrying = null;
        this.stun(target, now + C.SNATCH_STUN);
        this.take(p, type);
        st.snatches++;
        this.stats.get(targetId).snatched++;
        this.stats.get(targetId).stunned++;
        this.emitEvent({
          kind: 'snatch', by: socketId, name: p.name, slot: p.slot,
          target: targetId, targetName: target.name, targetSlot: target.slot, type,
        });
      } else {
        // hook: yank the carrier toward the hitter (but not into them)
        const d = dist(from.x, from.y, target.x, target.y);
        const pull = Math.min(C.HOOK_PULL, Math.max(0, d - C.PLAYER_RADIUS * 2));
        if (d > 0) {
          target.x += (from.x - target.x) / d * pull;
          target.y += (from.y - target.y) / d * pull;
        }
        this.emitEvent({
          kind: 'hit', by: socketId, target: targetId, hits,
          x: Math.round(target.x), y: Math.round(target.y), fx: Math.round(from.x), fy: Math.round(from.y),
        });
      }
      return;
    }

    // 3. Steal from an enemy crate — only if none of its owners is defending it
    const crate = this.crateAt(from);
    if (crate && crate.side !== p.side && crate.mushrooms.length && !this.isDefended(crate, now)) {
      const type = crate.mushrooms.pop();
      this.take(p, type);
      st.steals++;
      this.emitEvent({
        kind: 'steal', by: socketId, name: p.name, slot: p.slot,
        fromSide: crate.side, fromName: crate.name, members: crate.members, type,
      });
    }
  }

  handleDash(socketId) {
    const p = this.players.get(socketId);
    if (!p || this.ended) return;
    const now = Date.now();
    if (this.endsAt && now >= this.endsAt) { this.endGame('timeout'); return; }
    if (p.carrying || now < p.stunUntil || now < p.dashReadyAt) return;
    const intent = p.predicting && p.intent ? p.intent : p;
    p.dashAngle = intent.moving ? intent.angle : p.facing;
    p.facing = p.dashAngle;
    p.dashStartedAt = now;
    p.vx = p.vy = 0;
    p.dashUntil = now + C.DASH_TIME;
    p.dashReadyAt = now + this.cfg.dashCooldown * 1000;
    p.dashHit = false;
    p.tackle = null;
    this.emitEvent({ kind: 'dash', by: socketId, x: Math.round(p.x), y: Math.round(p.y) });
  }

  // A crate is defended while one of its (non-stunned) owners stands in its zone.
  isDefended(crate, now) {
    return crate.members.some((id) => {
      const o = this.players.get(id);
      return o && !o.awayUntil && now >= o.stunUntil && dist(o.x, o.y, crate.x, crate.y) <= C.CRATE_RADIUS;
    });
  }

  // The crate whose zone the player stands in (crates never overlap).
  crateAt(p) {
    return this.crates.find((c) => dist(p.x, p.y, c.x, c.y) <= C.CRATE_RADIUS) || null;
  }

  handleInput(socketId, data) {
    const p = this.players.get(socketId);
    if (!p || this.ended) return;
    if (data.roundId !== undefined) {
      if (data.roundId !== this.roundId || !Array.isArray(data.commands) || data.commands.length > 32) return;
      if (!data.intent || !Number.isFinite(data.intent.angle) || typeof data.intent.moving !== 'boolean') return;
      let previous = 0;
      for (const c of data.commands) {
        if (!c || !Number.isSafeInteger(c.seq) || c.seq <= previous || c.seq <= 0 ||
            !Number.isFinite(c.angle) || typeof c.moving !== 'boolean') return;
        previous = c.seq;
      }
      p.predicting = true;
      p.intent = { angle: data.intent.angle, moving: data.intent.moving };
      for (const c of data.commands) {
        if (c.seq <= p.receivedInputSeq) continue;
        p.inputQueue.push({ seq: c.seq, angle: c.angle, moving: c.moving });
        p.receivedInputSeq = c.seq;
      }
      // Bound memory after a very long stall (beyond what INPUT_BUDGET_MAX can repay).
      while (p.inputQueue.length > 120) p.inputSeq = p.inputQueue.shift().seq;
      // presses whose movement was skipped by that bound still happen
      while (p.pendingActions.length && p.pendingActions[0].seq <= p.inputSeq) {
        p.pendingActions.shift();
        this.handleAction(socketId, undefined, undefined, true);
        if (this.ended) return;
      }
      return;
    }
    if (p.predicting) return;
    const { angle, moving } = data;
    if (Number.isFinite(angle)) p.angle = angle;
    p.moving = !!moving;
  }

  // --- State ---------------------------------------------------------------

  // Terrain (bushes, muds) never changes, so it's only included in the full state
  // sent with game:start / game:spectate, not in every 20 Hz tick.
  getFullState(now = Date.now(), includeTerrain = true) {
    const players = {};
    for (const [id, p] of this.players) {
      players[id] = {
        name: p.name, slot: p.slot, side: p.side,
        x: p.x, y: p.y,
        angle: p.angle, moving: p.moving,
        inputSeq: p.inputSeq, facing: p.facing, vx: p.vx, vy: p.vy,
        stunUntil: p.stunUntil, dashStartedAt: p.dashStartedAt, dashUntil: p.dashUntil, dashAngle: p.dashAngle,
        carrying: p.carrying,
        effects: p.carrying ? { [p.carrying]: true } : {},   // active while carried
        tackle: p.tackle ? { target: p.tackle.target, hits: p.tackle.hits } : null,
        stun: Math.max(0, p.stunUntil - now),
        dashing: now < p.dashUntil,
        dashCd: Math.max(0, p.dashReadyAt - now),
        bush: p.inBush,
        away: p.awayUntil > 0,
      };
    }
    const state = {
      roundId: this.roundId,
      serverTime: now,
      mode: this.mode,
      winCount: this.winCount,
      mushroomCap: this.mushroomCap,
      mushroomTotal: this.totalMushrooms(),
      mapRadius: this.mapRadius,
      hotNextIn: Math.max(0, Math.ceil((this.nextHotAt - now) / 1000)),
      rush: this.endsAt > 0 && this.isRush(now),
      players,
      mushrooms: [...this.mushrooms.values()].map((m) => ({
        id: m.id, type: m.type, x: Math.round(m.x), y: Math.round(m.y),
        rot: this.cfg.rotTime > 0 ? Math.max(0, this.cfg.rotTime * 1000 - (now - m.born)) : null,   // ms until it rots
      })),
      crates: this.crates.map((c) => ({
        side: c.side, name: c.name, color: c.color, members: c.members,
        x: Math.round(c.x), y: Math.round(c.y), mushrooms: c.mushrooms,
        defended: this.isDefended(c, now),
      })),
      timer: Math.max(0, Math.ceil((this.endsAt - now) / 1000)),
    };
    if (includeTerrain) {
      state.cfg = this.cfg;
      state.bushes = this.bushes;
      state.muds = this.muds;
    }
    return state;
  }

  broadcastState(now) {
    this.io.emit('game:state', this.getFullState(now, false));
  }

  emitEvent(event) {
    this.io.emit('game:event', event);
  }

  // winnerSide: crate side that won (or null). In free-for-all a side is one player.
  endGame(reason, winnerSide = null) {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.tickTimer);

    const scores = this.crates
      .map((c) => ({ side: c.side, name: c.name, color: c.color, members: c.members, count: c.mushrooms.length }))
      .sort((a, b) => b.count - a.count);
    if (winnerSide === null && reason === 'timeout' && scores.length &&
        (scores.length === 1 || scores[0].count > scores[1].count)) {
      winnerSide = scores[0].side;
    }
    const winner = scores.find((s) => s.side === winnerSide) || null;
    const stats = [...this.stats.entries()].map(([id, s]) => ({ id, ...s, distance: Math.round(s.distance / 100) }));
    this.io.emit('game:end', {
      reason, mode: this.mode,
      winnerSide: winner ? winner.side : null,
      winnerName: winner ? winner.name : null,
      winnerIds: winner ? winner.members : [],
      scores, stats, awards: computeAwards(stats),
    });
    if (this.onGameEnd) this.onGameEnd();
  }

  addSpectator(socketId) { this.spectators.add(socketId); }

  // A player with a rejoin token keeps their spot for RECONNECT_WINDOW seconds
  // (standing still, carried mushroom dropped); without a token they leave at once.
  handleDisconnect(socketId) {
    this.spectators.delete(socketId);
    const p = this.players.get(socketId);
    if (!p || this.ended) return;
    if (p.carrying) this.addGroundMushroom(p.carrying, p.x, p.y);
    p.carrying = null;
    if (p.token) {
      p.awayUntil = Date.now() + C.RECONNECT_WINDOW * 1000;
      p.moving = false;
      p.vx = p.vy = 0;
      p.inputQueue = []; p.inputBudget = 0; p.intent = null; p.pendingActions = [];
      p.tackle = null;
      p.dashUntil = 0;
      this.emitEvent({ kind: 'away', name: p.name, slot: p.slot, seconds: C.RECONNECT_WINDOW });
      return;
    }
    this.removePlayer(socketId);
  }

  // The socket id of a disconnected player waiting for this token, or null.
  findAway(token) {
    if (!token || this.ended) return null;
    for (const [id, p] of this.players) if (p.awayUntil > Date.now() && p.token === token) return id;
    return null;
  }

  // Move a disconnected player's slot to their new socket id.
  rejoin(token, newId) {
    if (this.players.has(newId)) return false;
    const oldId = this.findAway(token);
    if (!oldId) return false;
    const p = this.players.get(oldId);
    p.awayUntil = 0;
    p.lastActionAt = 0;
    p.inputSeq = p.receivedInputSeq = 0;
    p.inputQueue = []; p.inputBudget = 0; p.predicting = false; p.intent = null; p.pendingActions = [];
    const rename = (map) => new Map([...map].map(([k, v]) => [k === oldId ? newId : k, v]));
    this.players = rename(this.players);
    this.stats = rename(this.stats);
    for (const c of this.crates) c.members = c.members.map((m) => (m === oldId ? newId : m));
    for (const o of this.players.values()) if (o.tackle && o.tackle.target === oldId) o.tackle.target = newId;
    this.emitEvent({ kind: 'back', name: p.name, slot: p.slot });
    return true;
  }

  removePlayer(socketId) {
    const p = this.players.get(socketId);
    if (!p) return;
    if (p.carrying) this.addGroundMushroom(p.carrying, p.x, p.y);
    this.players.delete(socketId);
    this.emitEvent({ kind: 'left', name: p.name, slot: p.slot });
    // Crates stay on the map (still stealable). Last side standing wins.
    const sides = new Set([...this.players.values()].map((o) => o.side));
    if (this.players.size === 0) this.endGame('abandoned');
    else if (sides.size === 1) this.endGame('abandoned', [...sides][0]);
  }
}

// Fun end-of-round titles: the top player in each category (if anyone scored).
const AWARDS = [
  { key: 'steals', emoji: '🫳', title: 'Kasa Hırsızı' },
  { key: 'snatches', emoji: '🥊', title: 'Kapma Ustası' },
  { key: 'dashHits', emoji: '💥', title: 'Buldozer' },
  { key: 'gifts', emoji: '🎁', title: 'Hediyeci' },
  { key: 'snatched', emoji: '😵', title: 'Kurban' },
  { key: 'distance', emoji: '👟', title: 'Maratoncu' },
];

function computeAwards(stats) {
  const out = [];
  for (const a of AWARDS) {
    const top = stats.slice().sort((x, y) => y[a.key] - x[a.key])[0];
    if (top && top[a.key] > 0) out.push({ ...a, id: top.id, name: top.name, slot: top.slot, value: top[a.key] });
  }
  return out;
}

function randomType() {
  return MUSHROOM_TYPES[Math.floor(Math.random() * MUSHROOM_TYPES.length)];
}

// First contact along a segment with a player's hit circle, or Infinity.
function segmentHit(ax, ay, bx, by, px, py, radius) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const x = px - ax, y = py - ay;
  if (x * x + y * y <= radius * radius) return 0;
  if (!len2) return Infinity;
  const dot = x * dx + y * dy;
  const discriminant = dot * dot - len2 * (x * x + y * y - radius * radius);
  if (discriminant < 0) return Infinity;
  const t = (dot - Math.sqrt(discriminant)) / len2;
  return t >= 0 && t <= 1 ? t : Infinity;
}

function dist(x1, y1, x2, y2) {
  return Math.hypot(x1 - x2, y1 - y2);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

module.exports = Game;
