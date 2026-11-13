const C = require('../shared/constants');

// One round of the game. The server is authoritative: clients only send
// input, the server simulates and broadcasts state every tick.
// Put your game rules in tick() / handleInput() / endGame().
class Game {
  constructor(io, playerEntries, onGameEnd) {
    this.io = io;
    this.onGameEnd = onGameEnd;
    this.tickTimer = null;
    this.timeRemaining = C.GAME_DURATION;
    this.ended = false;
    this.spectators = new Set();

    this.players = new Map();
    for (const [id, { name }] of playerEntries) {
      this.players.set(id, {
        name,
        x: Math.random() * C.WORLD_WIDTH,
        y: Math.random() * C.WORLD_HEIGHT,
        angle: 0,
        moving: false,
      });
    }
  }

  start() {
    this.io.emit('game:start', this.getFullState());
    let elapsed = 0;
    this.tickTimer = setInterval(() => {
      this.tick(C.TICK_INTERVAL / 1000);
      elapsed += C.TICK_INTERVAL;
      if (elapsed >= 1000) {
        elapsed -= 1000;
        this.timeRemaining--;
        if (this.timeRemaining <= 0) this.endGame();
      }
    }, C.TICK_INTERVAL);
  }

  tick(dt) {
    for (const p of this.players.values()) {
      if (!p.moving) continue;
      const step = C.PLAYER_SPEED * dt;
      p.x = clamp(p.x + Math.cos(p.angle) * step, 0, C.WORLD_WIDTH);
      p.y = clamp(p.y + Math.sin(p.angle) * step, 0, C.WORLD_HEIGHT);
    }
    this.broadcastState();
  }

  handleInput(socketId, { angle, moving }) {
    const p = this.players.get(socketId);
    if (!p) return;
    if (Number.isFinite(angle)) p.angle = angle;
    p.moving = !!moving;
  }

  serializePlayers() {
    const out = {};
    for (const [id, p] of this.players) {
      out[id] = { name: p.name, x: p.x, y: p.y, angle: p.angle, moving: p.moving };
    }
    return out;
  }

  getFullState() {
    return { players: this.serializePlayers(), timer: this.timeRemaining };
  }

  broadcastState() {
    this.io.emit('game:state', this.getFullState());
  }

  endGame(result = {}) {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.tickTimer);
    this.io.emit('game:end', result);
    if (this.onGameEnd) this.onGameEnd();
  }

  addSpectator(socketId) { this.spectators.add(socketId); }

  handleDisconnect(socketId) {
    this.spectators.delete(socketId);
    if (!this.players.delete(socketId)) return;
    if (this.players.size === 0) this.endGame();
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

module.exports = Game;
