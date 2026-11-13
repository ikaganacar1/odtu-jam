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
    this.settings = C.defaultSettings();   // round settings, admin-editable
    this.onGameStart = null;   // set by index.js: (entries, mode, spectatorIds)
  }

  addPlayer(socket, name, token = null, profile = null) {
    if (this.players.has(socket.id)) return true;
    if (this.players.size >= C.MAX_PLAYERS) {
      socket.emit('lobby:full');
      return false;
    }
    this.players.set(socket.id, { name, ready: false, team: null, spectator: false, token, admin: false, profile: cleanProfile(profile) });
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
    if (!C.isAdminName(name)) player.admin = false;   // renaming away drops admin rights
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

  // Admin = an admin name (C.ADMIN_NAMES) that has also entered the admin password.
  isAdmin(socketId) {
    const player = this.players.get(socketId);
    return !!player && player.admin && C.isAdminName(player.name);
  }

  // Grants admin rights if the player has an admin name and the password matches.
  login(socketId, password, expected) {
    const player = this.players.get(socketId);
    if (!player || !C.isAdminName(player.name) || typeof password !== 'string' || password !== expected) return false;
    player.admin = true;
    this.broadcast();
    return true;
  }

  // Admin: remove a player from the lobby. Returns true if they were removed.
  kick(adminId, targetId) {
    if (!this.isAdmin(adminId) || adminId === targetId || !this.players.has(targetId)) return false;
    this.removePlayer(targetId);
    return true;
  }

  setProfile(socketId, profile) {
    const player = this.players.get(socketId);
    if (!player) return;
    player.profile = cleanProfile(profile);
    this.broadcast();
  }

  // Admin: change one round setting (clamped to its allowed range) or reset all.
  setSetting(adminId, key, value) {
    if (!this.isAdmin(adminId) || this.gameActive) return false;
    if (key === '__reset__') this.settings = C.defaultSettings();
    else if (C.SETTINGS.some((d) => d.key === key)) this.settings = C.cleanSettings({ ...this.settings, [key]: value });
    else return false;
    this.broadcast();
    return true;
  }

  // Admin: move a player to / from the spectators.
  adminSetSpectator(adminId, targetId, spectator) {
    if (!this.isAdmin(adminId) || !this.players.has(targetId)) return false;
    this.setSpectator(targetId, spectator);
    return true;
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
        this.onGameStart(entries, this.mode, spectators, { ...this.settings });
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
        id, name: p.name, ready: p.ready, spectator: p.spectator, admin: this.isAdmin(id),
        team: p.team, finalTeam: teams.has(id) ? teams.get(id) : null,
        profile: p.profile,
      });
    }
    this.io.emit('lobby:update', {
      players, mode: this.mode, minPlayers: this.minPlayers(), blocker: this.blocker(),
      settings: this.settings,
    });
  }
}

// Profile numbers come from the player's own device, so only small sanity
// checks: non-negative integers, wins never above games.
function cleanProfile(p) {
  if (!p || typeof p !== 'object') return null;
  const int = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(100000, Math.floor(v))) : 0);
  const games = int(p.games);
  return { games, wins: Math.min(games, int(p.wins)) };
}

module.exports = Lobby;
