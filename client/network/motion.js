// Prediction for our player; timestamped interpolation for everybody else.
var MotionClient = (function () {
  var M = typeof module !== 'undefined' && module.exports ? require('../../shared/movement') : MOVEMENT;
  var MAX_PENDING = 120;
  var STALE_MS = 500;
  var BUFFER_MS = 100;

  function copyPlayer(p) {
    return { x: p.x, y: p.y, angle: p.angle, moving: p.moving, facing: p.facing,
      vx: p.vx || 0, vy: p.vy || 0, carrying: p.carrying, stunUntil: p.stunUntil || 0, dashUntil: p.dashUntil || 0,
      dashStartedAt: p.dashStartedAt || 0, dashAngle: p.dashAngle || 0 };
  }

  class MotionClient {
    constructor() { this.reset(); }

    reset() {
      this.roundId = null;
      this.world = null;
      this.pending = [];
      this.unsent = [];
      this.snapshots = [];
      this.renderPlayers = {};
      this.seq = 0;
      this.local = null;
      this.accumulator = 0;
      this.lastFrame = null;
      this.receivedAt = 0;
      this.serverTime = 0;
      this.lastRenderTime = 0;
    }

    receive(s, id, now, reset) {
      if (!s.roundId || !Number.isFinite(s.serverTime)) return false;
      if (this.roundId && this.roundId !== s.roundId && !reset) return false;
      if (reset || !this.roundId) this.reset();
      if (this.snapshots.length && s.serverTime <= this.serverTime) return false;
      this.roundId = s.roundId;
      this.serverTime = s.serverTime;
      this.receivedAt = now;
      this.world = { mapRadius: s.mapRadius, crates: s.crates || (this.world && this.world.crates) || [], muds: s.muds || (this.world && this.world.muds) || [] };
      this.snapshots.push(s);
      if (this.snapshots.length > 32) this.snapshots.shift();
      var me = s.players[id];
      if (me) {
        var ack = me.inputSeq || 0;
        this.seq = Math.max(this.seq, ack);
        this.pending = this.pending.filter(function (c) { return c.seq > ack; });
        this.unsent = this.unsent.filter(function (c) { return c.seq > ack; });
        this.local = copyPlayer(me);
        this.simTime = s.serverTime;
        // Replay movement only. Actions and their side effects stay on the server.
        // Dash uses server time, not the age/count of unacknowledged walking input.
        if (s.serverTime >= this.local.dashUntil) {
          for (var c of this.pending) {
            if (c.dash) continue;
            this.simTime += M.STEP_MS;
            M.step(this.local, c, M.STEP_MS / 1000, this.simTime, this.world);
          }
        }
      } else {
        this.local = null;
        this.pending = []; this.unsent = [];
      }
      if (this.lastFrame === null) this.lastFrame = now;
      return true;
    }

    advance(now, input) {
      if (!this.local) return null;
      now = Math.max(now, this.lastFrame);
      var elapsed = Math.max(0, Math.min(100, now - this.lastFrame));
      this.lastFrame = now;
      if (now - this.receivedAt > STALE_MS || this.pending.length >= MAX_PENDING) {
        this.accumulator = 0;
        return this.local;
      }
      this.accumulator += elapsed;
      while (this.accumulator + 1e-6 >= M.STEP_MS && this.pending.length < MAX_PENDING) {
        var command = { seq: ++this.seq, angle: input.angle, moving: input.moving,
          dash: this.simTime < this.local.dashUntil };
        this.pending.push(command);
        this.unsent.push(command);
        var dashDt = M.dash(this.local, this.simTime, this.simTime + M.STEP_MS, this.world);
        this.simTime += M.STEP_MS;
        M.step(this.local, command, Math.max(0, M.STEP_MS / 1000 - dashDt), this.simTime, this.world);
        this.accumulator -= M.STEP_MS;
      }
      // Render the remainder without recording/applying it twice to simulation state.
      var visual = copyPlayer(this.local);
      var visualDash = M.dash(visual, this.simTime, this.simTime + this.accumulator, this.world);
      M.step(visual, input, Math.max(0, this.accumulator / 1000 - visualDash),
        this.simTime + this.accumulator, this.world);
      return visual;
    }

    takeCommands() {
      var out = this.unsent.map(function (c) { return { seq: c.seq, angle: c.angle, moving: c.moving }; });
      this.unsent = [];
      return out;
    }

    positions(now, id, input) {
      var out = {};
      if (!this.snapshots.length) return out;
      // A late packet may adjust the clock estimate, but rendering never runs backward.
      var time = Math.max(this.lastRenderTime,
        Math.min(this.serverTime, this.serverTime + now - this.receivedAt - BUFFER_MS));
      this.lastRenderTime = time;
      var a = this.snapshots[0], b = a;
      for (var s of this.snapshots) {
        if (s.serverTime <= time) a = s;
        b = s;
        if (s.serverTime >= time) break;
      }
      var alpha = b.serverTime > a.serverTime ? Math.max(0, Math.min(1,
        (time - a.serverTime) / (b.serverTime - a.serverTime))) : 0;
      var latest = this.snapshots[this.snapshots.length - 1];
      for (var key of Object.keys(latest.players)) {
        var p = a.players[key] || b.players[key] || latest.players[key];
        var q = b.players[key] || p;
        this.renderPlayers[key] = key === id ? latest.players[key] : (alpha >= 1 ? q : p);
        out[key] = { x: p.x + (q.x - p.x) * alpha, y: p.y + (q.y - p.y) * alpha };
      }
      var local = this.advance(now, input);
      if (local && latest.players[id]) out[id] = { x: local.x, y: local.y };
      return out;
    }

    isStale(now) { return this.pending.length >= MAX_PENDING || now - this.receivedAt > STALE_MS; }
  }
  return MotionClient;
})();

if (typeof module !== 'undefined' && module.exports) module.exports = MotionClient;
