const express = require('express');
const compression = require('compression');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const C = require('../shared/constants');
const Lobby = require('./lobby');
const Game = require('./game');

// Optional sub-path deployment, e.g. APP_BASE_PATH=/mygame behind a reverse proxy
const BASE = process.env.APP_BASE_PATH || '';
const PORT = process.env.PORT || 3000;

const app = express();
app.use(compression());
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  transports: ['websocket', 'polling'],
  path: BASE + '/socket.io',
});

// Caching: ?v=N versioned files cached forever, media 1 week, everything else revalidated
app.use((req, res, next) => {
  if (req.query.v) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (/\.(png|jpg|webp|svg|mp3|ogg|wav)$/i.test(req.path)) {
    res.setHeader('Cache-Control', 'public, max-age=604800');
  } else {
    res.setHeader('Cache-Control', 'no-cache');
  }
  next();
});

app.use(BASE, express.static(path.join(__dirname, '..', 'client')));
app.use(BASE + '/shared', express.static(path.join(__dirname, '..', 'shared')));

const lobby = new Lobby(io);
let game = null;

function cleanName(name) {
  return String(name || '').trim().slice(0, C.NAME_MAX_LENGTH) || 'Player';
}

lobby.onGameStart = (playerEntries) => {
  console.log('Game starting with', playerEntries.length, 'players');
  game = new Game(io, playerEntries, () => {
    game = null;
    lobby.resetReady();
    console.log('Returned to lobby');
  });
  game.start();
};

io.on('connection', (socket) => {
  console.log('Connected:', socket.id);

  socket.on('join', ({ name } = {}) => {
    if (game) {
      game.addSpectator(socket.id);
      socket.emit('game:spectate', game.getFullState());
      return;
    }
    lobby.addPlayer(socket, cleanName(name));
  });

  socket.on('name:update', ({ name } = {}) => {
    if (!game) lobby.setName(socket.id, cleanName(name));
  });

  socket.on('ready', ({ ready } = {}) => {
    if (!game) lobby.setReady(socket.id, !!ready);
  });

  socket.on('input', (data) => {
    if (game) game.handleInput(socket.id, data || {});
  });

  socket.on('action', () => {
    if (game) game.handleAction(socket.id);
  });

  socket.on('disconnect', () => {
    console.log('Disconnected:', socket.id);
    if (game) {
      game.handleDisconnect(socket.id);
    }
    lobby.removePlayer(socket.id);
  });
});

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}${BASE}/`);
});
