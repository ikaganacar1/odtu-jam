const C = require('../shared/constants');

// Holds connected players before a round starts. When everyone is ready,
// runs a countdown and hands the player list to onGameStart.
class Lobby {
  constructor(io) {
    this.io = io;
    this.players = new Map(); // socketId -> { name, ready }
    this.countdownTimer = null;
    this.countdownSeconds = 0;
    this.gameActive = false;
    this.onGameStart = null; // set by index.js
  }

  addPlayer(socket, name) {
    if (this.players.has(socket.id)) return true;
    if (this.players.size >= C.MAX_PLAYERS) {
      socket.emit('lobby:full');
      return false;
    }
    this.players.set(socket.id, { name, ready: false });
    this.cancelCountdown();
    this.broadcast();
    return true;
  }

  removePlayer(socketId) {
    if (!this.players.delete(socketId)) return;
    this.checkAllReady();
    this.broadcast();
  }

  setName(socketId, name) {
    const player = this.players.get(socketId);
    if (!player) return;
    player.name = name;
    this.broadcast();
  }

  setReady(socketId, ready) {
    const player = this.players.get(socketId);
    if (!player) return;
    player.ready = ready;
    this.broadcast();
    this.checkAllReady();
  }

  resetReady() {
    for (const p of this.players.values()) p.ready = false;
    this.broadcast();
  }

  setGameActive(active) {
    this.gameActive = active;
    this.cancelCountdown();
  }

  checkAllReady() {
    if (this.gameActive) return;
    const values = [...this.players.values()];
    const allReady = values.length >= C.MIN_PLAYERS && values.every((p) => p.ready);
    if (allReady && !this.countdownTimer) this.startCountdown();
    else if (!allReady) this.cancelCountdown();
  }

  startCountdown() {
    if (this.gameActive || this.countdownTimer) return;
    this.countdownSeconds = C.START_DELAY;
    this.io.emit('lobby:countdown', { seconds: this.countdownSeconds });
    this.countdownTimer = setInterval(() => {
      this.countdownSeconds--;
      if (this.countdownSeconds <= 0) {
        this.cancelCountdown();
        if (this.onGameStart) this.onGameStart([...this.players.entries()]);
      } else {
        this.io.emit('lobby:countdown', { seconds: this.countdownSeconds });
      }
    }, 1000);
  }

  cancelCountdown() {
    if (!this.countdownTimer) return;
    clearInterval(this.countdownTimer);
    this.countdownTimer = null;
    this.io.emit('lobby:countdown', { seconds: 0 });
  }

  broadcast() {
    const players = [];
    for (const [id, p] of this.players) players.push({ id, name: p.name, ready: p.ready });
    this.io.emit('lobby:update', { players });
  }
}

module.exports = Lobby;
