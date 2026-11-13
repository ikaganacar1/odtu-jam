// Minimal placeholder client: lobby + canvas rendering of players as circles.
// Replace the rendering with your engine of choice (Phaser, PixiJS, plain canvas...).
var $ = function (id) { return document.getElementById(id); };
var canvas = $('game');
var ctx = canvas.getContext('2d');
var state = null;   // latest game:state from server
var ready = false;
var keys = {};

function resize() { canvas.width = innerWidth; canvas.height = innerHeight; }
addEventListener('resize', resize);
resize();

function showLobby() {
  $('lobby').style.display = 'flex';
  canvas.style.display = 'none';
  $('hud').style.display = 'none';
  ready = false;
  $('readyBtn').textContent = 'Ready';
}

function showGame() {
  $('lobby').style.display = 'none';
  canvas.style.display = 'block';
  $('hud').style.display = 'block';
}

network.connect().then(function () {
  network.emit('join', { name: $('name').value || localStorage.getItem('name') || '' });
});

$('name').value = (function () { try { return localStorage.getItem('name') || ''; } catch (e) { return ''; } })();
$('name').addEventListener('change', function () {
  try { localStorage.setItem('name', this.value); } catch (e) {}
  network.emit('name:update', { name: this.value });
});
$('readyBtn').addEventListener('click', function () {
  ready = !ready;
  this.textContent = ready ? 'Not ready' : 'Ready';
  network.emit('ready', { ready: ready });
});

network.on('lobby:update', function (data) {
  $('players').innerHTML = data.players.map(function (p) {
    var me = p.id === network.id ? ' (you)' : '';
    return '<li>' + (p.ready ? '✅ ' : '⬜ ') + escapeHtml(p.name) + me + '</li>';
  }).join('');
});
network.on('lobby:countdown', function (d) { $('countdown').textContent = d.seconds > 0 ? d.seconds : ''; });
network.on('lobby:full', function () { alert('Lobby is full'); });
network.on('game:start', function (s) { state = s; showGame(); });
network.on('game:spectate', function (s) { state = s; showGame(); });
network.on('game:state', function (s) { state = s; });
network.on('game:end', function () { state = null; showLobby(); network.emit('join', { name: $('name').value }); });

// --- Input: WASD / arrows, or hold mouse/touch to move towards pointer ---
var pointer = null;
addEventListener('keydown', function (e) { keys[e.key.toLowerCase()] = true; });
addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener('pointerdown', function (e) { pointer = e; });
canvas.addEventListener('pointermove', function (e) { if (pointer) pointer = e; });
addEventListener('pointerup', function () { pointer = null; });

var lastSent = '';
setInterval(function () {
  if (!state) return;
  var dx = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0);
  var dy = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.arrowup ? 1 : 0);
  if (pointer) { dx = pointer.clientX - canvas.width / 2; dy = pointer.clientY - canvas.height / 2; }
  var input = { angle: Math.atan2(dy, dx), moving: dx !== 0 || dy !== 0 };
  var key = JSON.stringify(input);
  if (key !== lastSent) { network.emit('input', input); lastSent = key; }
}, 1000 / CONSTANTS.TICK_RATE);

// --- Render ---
function draw() {
  requestAnimationFrame(draw);
  if (!state) return;
  var me = state.players[network.id];
  var camX = me ? me.x : CONSTANTS.WORLD_WIDTH / 2;
  var camY = me ? me.y : CONSTANTS.WORLD_HEIGHT / 2;

  ctx.fillStyle = '#111';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(canvas.width / 2 - camX, canvas.height / 2 - camY);

  ctx.strokeStyle = '#444';
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, CONSTANTS.WORLD_WIDTH, CONSTANTS.WORLD_HEIGHT);

  for (var id in state.players) {
    var p = state.players[id];
    ctx.fillStyle = id === network.id ? '#3b82f6' : '#ef4444';
    ctx.beginPath();
    ctx.arc(p.x, p.y, CONSTANTS.PLAYER_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#eee';
    ctx.font = '14px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(p.name, p.x, p.y - CONSTANTS.PLAYER_RADIUS - 6);
  }
  ctx.restore();
  $('hud').textContent = 'Time: ' + state.timer + 's';
}
draw();

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
