const C = require('../shared/constants');

// Holds connected players before a round starts. When everyone who plays is
// ready, runs a countdown and hands the player list to onGameStart.
//
// Each lobby player can pick a team (team mode) or sit out as a spectator.
class Lobby {
  constructor(io) {
    this.io = io;
    this.players = new Map(); // socketId -> { name, ready, team: 0|1|null (auto), spectator, token }
    this.countdownTimer = null;
    this.countdownSeconds = 0;
    this.gameActive = false;
    this.mode = 'teams';       // 'teams' (default) | 'ffa' (everyone for themselves)
    this.onGameStart = null;   // set by index.js: (entries, mode, spectatorIds)
  }

  addPlayer(socket, name, token = null) {
    if (this.players.has(socket.id)) return true;
    if (this.players.size >= C.MAX_PLAYERS) {
      socket.emit('lobby:full');
      return false;
    }
    this.players.set(socket.id, { name, ready: false, team: null, spectator: false, token });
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

  setMode(socketId, mode) {
    if (!this.players.has(socketId) || (mode !== 'ffa' && mode !== 'teams') || mode === this.mode) return;
    this.mode = mode;
    this.broadcast();
    this.checkAllReady();
  }

  // team: 0 | 1 | null (auto-balance)
  setTeam(socketId, team) {
    const player = this.players.get(socketId);
    if (!player || !(team === null || team === 0 || team === 1)) return;
    player.team = team;
    player.spectator = false;
    this.broadcast();
    this.checkAllReady();
  }

  setSpectator(socketId, spectator) {
    const player = this.players.get(socketId);
    if (!player || typeof spectator !== 'boolean') return;
    player.spectator = spectator;
    if (spectator) player.ready = false;
    this.broadcast();
    this.checkAllReady();
  }

  minPlayers() {
    return this.mode === 'teams' ? Math.max(C.MIN_PLAYERS, C.TEAM_MIN_PLAYERS) : C.MIN_PLAYERS;
  }

  playing() {
    return [...this.players.entries()].filter(([, p]) => !p.spectator);
  }

  // Final team per playing socket: chosen teams kept, "auto" players fill the smaller team.
  assignTeams() {
    const counts = [0, 0];
    const out = new Map();
    for (const [id, p] of this.playing()) {
      if (p.team !== null) { out.set(id, p.team); counts[p.team]++; }
    }
    for (const [id, p] of this.playing()) {
      if (p.team !== null) continue;
      const team = counts[0] <= counts[1] ? 0 : 1;
      out.set(id, team);
      counts[team]++;
    }
    return { teams: out, counts };
  }

  // Why the round can't start yet (null when it can).
  blocker() {
    const playing = this.playing();
    if (playing.length < this.minPlayers()) return 'players';
    if (this.mode === 'teams') {
      const { counts } = this.assignTeams();
      if (counts[0] === 0 || counts[1] === 0) return 'teams';
    }
    return null;
  }

  setReady(socketId, ready) {
    const player = this.players.get(socketId);
    if (!player || player.spectator) return;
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
    const allReady = !this.blocker() && this.playing().every(([, p]) => p.ready);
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
        if (!this.onGameStart) return;
        const { teams } = this.assignTeams();
        const entries = this.playing().map(([id, p]) => [id, { name: p.name, token: p.token, team: teams.get(id) }]);
        const spectators = [...this.players.entries()].filter(([, p]) => p.spectator).map(([id]) => id);
        this.onGameStart(entries, this.mode, spectators);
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
    const { teams } = this.mode === 'teams' ? this.assignTeams() : { teams: new Map() };
    const players = [];
    for (const [id, p] of this.players) {
      players.push({
        id, name: p.name, ready: p.ready, spectator: p.spectator,
        team: p.team, finalTeam: teams.has(id) ? teams.get(id) : null,
      });
    }
    this.io.emit('lobby:update', {
      players, mode: this.mode, minPlayers: this.minPlayers(), blocker: this.blocker(),
    });
  }
}

module.exports = Lobby;
