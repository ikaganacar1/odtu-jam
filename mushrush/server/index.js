const express = require('express');
const compression = require('compression');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const C = require('../shared/constants');
const Lobby = require('./lobby');
const Game = require('./game');

function mountMushRush({
  base = process.env.APP_BASE_PATH || '',
  network = process.env.MUSHRUSH_NETWORK || 'preview',
  app = express(),
  server = http.createServer(app),
  standalone = false,
} = {}) {
// Optional sub-path deployment, e.g. APP_BASE_PATH=/mygame behind a reverse proxy
const BASE = base;
// Lobby admin password (admins also need an admin name, see C.ADMIN_NAMES).
// Override on the server with ADMIN_PASSWORD=... in the environment.
const NETWORK = network;
if (!['preview','lan','online'].includes(NETWORK)) throw new Error('Invalid MUSHRUSH_NETWORK');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || null;
const ADMIN_MAX_ATTEMPTS = 10;
const PORT = process.env.PORT || 3000;

if (standalone) app.use(compression());
const io = new Server(server, {
  cors: { origin: '*' },
  transports: ['websocket', 'polling'],
  path: BASE + '/socket.io',
  destroyUpgrade: standalone,
});

// Caching: ?v=N versioned files cached forever, media 1 week, everything else revalidated
app.use(BASE || '/', (req, res, next) => {
  if (req.query.v) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (/\.(png|jpg|webp|svg|mp3|ogg|wav)$/i.test(req.path)) {
    res.setHeader('Cache-Control', 'public, max-age=604800');
  } else {
    res.setHeader('Cache-Control', 'no-cache');
  }
  next();
});

if (NETWORK === 'online') {
  app.get(BASE + '/mushrush', (req,res) => res.redirect(308, BASE + '/'));
}

app.use(BASE, express.static(path.join(__dirname, '..', 'client')));
app.use(BASE + '/shared', express.static(path.join(__dirname, '..', 'shared')));
// QR code generator for the lobby's invite dialog (npm: qrcode-generator, MIT)
app.get(BASE + '/vendor/qrcode.js', (req, res) => {
  const file = require.resolve('qrcode-generator/qrcode.js');
  res.sendFile(path.basename(file), { root: path.dirname(file) });
});

const lobby = new Lobby(io, NETWORK);
let game = null;

function cleanName(name) {
  return (typeof name === 'string' ? name : '').trim().slice(0, C.NAME_MAX_LENGTH) || 'Player';
}

// Client-generated id kept in localStorage so a dropped player can rejoin.
function cleanToken(token) {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(token) ? token : null;
}

function isPayload(data) {
  return data !== null && typeof data === 'object' && !Array.isArray(data);
}

lobby.onGameStart = (playerEntries, mode, spectatorIds = [], settings = {}) => {
  if (game) return;
  lobby.setGameActive(true);
  console.log('Game starting with', playerEntries.length, 'players');
  const round = new Game(io, playerEntries, () => {
    if (game !== round) return;
    game = null;
    lobby.setGameActive(false);
    lobby.resetReady();
    console.log('Returned to lobby');
  }, { mode, settings });
  game = round;
  game.start();
  // lobby players who chose to watch
  for (const id of spectatorIds) {
    game.addSpectator(id);
    io.to(id).emit('game:spectate', game.getFullState());
  }
};

io.on('connection', (socket) => {
  console.log('Connected:', socket.id);

  socket.on('join', (data = {}) => {
    if (!isPayload(data) || (data.name !== undefined && typeof data.name !== 'string')) return;
    if (game && game.players.has(socket.id)) return;
    const token = cleanToken(data.token);
    if (game && !data.freshPage && token && game.rejoin(token, socket.id)) {
      // back into the running round with the same player, crate and stats
      lobby.addPlayer(socket, cleanName(data.name), token, data.profile);
      socket.emit('game:rejoin', game.getFullState());
      return;
    }
    if (game) {
      game.addSpectator(socket.id);
      socket.emit('game:spectate', game.getFullState());
      return;
    }
    lobby.addPlayer(socket, cleanName(data.name), token, data.profile);
  });

  socket.on('name:update', (data) => {
    if (!isPayload(data) || typeof data.name !== 'string') return;
    if (!game) lobby.setName(socket.id, cleanName(data.name));
  });

  socket.on('ready', (data) => {
    if (!isPayload(data) || typeof data.ready !== 'boolean') return;
    if (!game) lobby.setReady(socket.id, data.ready);
  });

  socket.on('input', (data) => {
    if (!isPayload(data)) return;
    if (data.roundId === undefined && (!Number.isFinite(data.angle) || typeof data.moving !== 'boolean')) return;
    if (game) game.handleInput(socket.id, data);
  });

  socket.on('action', (data) => {
    if (data !== undefined && (!isPayload(data) || !game || data.roundId !== game.roundId)) return;
    if (game) game.handleAction(socket.id, data && data.inputSeq);
  });

  socket.on('dash', (data) => {
    if (data !== undefined && (!isPayload(data) || !game || data.roundId !== game.roundId)) return;
    if (game) game.handleDash(socket.id);
  });

  socket.on('character:set', (data) => {
    if (!game && isPayload(data)) lobby.setCharacter(socket.id, data.character);
  });

  socket.on('lan:request', () => {
    if (NETWORK !== 'online' || game || !lobby.players.has(socket.id)) return;
    const now = Date.now();
    if (now - (socket.data.lanRequestedAt || 0) < 3000) return;
    socket.data.lanRequestedAt = now;
    for (const id of lobby.players.keys()) io.to(id).emit('lan:request');
  });

  socket.on('lan:handoff', data => {
    if (NETWORK !== 'online' || game || !lobby.players.has(socket.id) || !isPayload(data)) return;
    if (typeof data.address !== 'string' || data.address.length > 80) return;
    const match = /^(?:http:\/\/)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})(?::3012)?\/?$/.exec(data.address.trim());
    if (!match) return socket.emit('lan:error');
    const [a,b,c,d] = match[1].split('.').map(Number);
    const local = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
    if (!local || [a,b,c,d].some(n => n > 255)) return socket.emit('lan:error');
    const url = 'http://' + [a,b,c,d].join('.') + ':3012/';
    for (const id of lobby.players.keys()) io.to(id).emit('lan:handoff',{url});
  });

  socket.on('connection-mode:set', data => {
    if (!game && isPayload(data)) lobby.setConnectionMode(socket.id, data.mode);
  });

  socket.on('view:set', (data) => {
    if (!game && isPayload(data)) lobby.setView(socket.id, data.view);
  });

  socket.on('team:set', (data) => {
    if (!isPayload(data) || !(data.team === null || data.team === 0 || data.team === 1)) return;
    if (!game) lobby.setTeam(socket.id, data.team);
  });

  socket.on('spectate:set', (data) => {
    if (!isPayload(data) || typeof data.spectator !== 'boolean') return;
    if (!game) lobby.setSpectator(socket.id, data.spectator);
  });

  socket.on('admin:login', (data) => {
    if (!ADMIN_PASSWORD || !isPayload(data) || typeof data.password !== 'string' || data.password.length > 64) return;
    socket.data.adminAttempts = (socket.data.adminAttempts || 0) + 1;
    if (socket.data.adminAttempts > ADMIN_MAX_ATTEMPTS) return socket.emit('admin:login', { ok: false, locked: true });
    socket.emit('admin:login', { ok: lobby.login(socket.id, data.password, ADMIN_PASSWORD) });
  });

  // Admin-only lobby moderation (admin name + password, see admin:login)
  socket.on('admin:kick', (data) => {
    if (!isPayload(data) || typeof data.id !== 'string' || game) return;
    if (!lobby.kick(socket.id, data.id)) return;
    const target = io.sockets.sockets.get(data.id);
    if (target) {
      target.emit('lobby:kicked');
      target.disconnect(true);
    }
  });

  socket.on('profile:update', (data) => {
    if (!isPayload(data) || !isPayload(data.profile)) return;
    lobby.setProfile(socket.id, data.profile);
  });

  socket.on('admin:setting', (data) => {
    if (!isPayload(data) || typeof data.key !== 'string' || (data.key !== '__reset__' && !Number.isFinite(data.value)) || game) return;
    lobby.setSetting(socket.id, data.key, data.value);
  });

  socket.on('admin:spectate', (data) => {
    if (!isPayload(data) || typeof data.id !== 'string' || typeof data.spectator !== 'boolean' || game) return;
    lobby.adminSetSpectator(socket.id, data.id, data.spectator);
  });

  socket.on('mode:set', (data) => {
    if (!isPayload(data) || typeof data.mode !== 'string') return;
    if (!game) lobby.setMode(socket.id, data.mode);
  });

  socket.on('disconnect', () => {
    console.log('Disconnected:', socket.id);
    if (game) {
      game.handleDisconnect(socket.id);
    }
    lobby.removePlayer(socket.id);
  });
});

if (standalone) server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}${BASE}/`);
});
return {app,server,io};
}

if (require.main === module) mountMushRush({standalone:true});
module.exports = mountMushRush;
