// Mantar Kapışması — client. No image/audio assets: everything is drawn on canvas.
var C = CONSTANTS;
var $ = function (id) { return document.getElementById(id); };
var canvas = $('game');
var ctx = canvas.getContext('2d');

var dpr = 1;
var view = { w: 0, h: 0, scale: 1, ox: 0, oy: 0 };
var state = null;          // latest server snapshot
var renderPos = {};        // id -> smoothed {x, y}
var mode = 'lobby';        // lobby | playing | spectating | result
var wasSpectator = false;
var keys = {};
var joy = { id: null, bx: 0, by: 0, x: 0, y: 0, max: 60 };
var actionBtn = { x: 0, y: 0, r: 46, pressedUntil: 0 };
var isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
var lastCarrying = null;

// ---------------------------------------------------------------- layout

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  view.w = innerWidth;
  view.h = innerHeight;
  canvas.width = Math.round(view.w * dpr);
  canvas.height = Math.round(view.h * dpr);
  canvas.style.width = view.w + 'px';
  canvas.style.height = view.h + 'px';
  view.scale = Math.min(view.w / C.WORLD_WIDTH, view.h / C.WORLD_HEIGHT);
  view.ox = (view.w - C.WORLD_WIDTH * view.scale) / 2;
  view.oy = (view.h - C.WORLD_HEIGHT * view.scale) / 2;
  actionBtn.r = Math.max(32, Math.min(56, view.h * 0.11));
  actionBtn.x = view.w - actionBtn.r - 14;
  actionBtn.y = view.h * 0.5;            // right-middle: crates sit in the corners
  joy.max = Math.max(40, Math.min(70, view.h * 0.14));
}
addEventListener('resize', resize);
resize();

function setMode(m) {
  mode = m;
  $('lobby').classList.toggle('hidden', m !== 'lobby');
  $('result').classList.toggle('hidden', m !== 'result');
  if (m !== 'playing') { joy.id = null; keys = {}; }
}

// ---------------------------------------------------------------- lobby

$('legend').innerHTML = Object.keys(C.MUSHROOMS).map(function (t) {
  var m = C.MUSHROOMS[t];
  return '<div><span class="dot" style="background:' + m.color + '"></span><b>' + m.name + '</b>: ' + m.desc + '</div>';
}).join('');

function savedName() { try { return localStorage.getItem('name') || ''; } catch (e) { return ''; } }
$('name').value = savedName();
$('name').addEventListener('change', function () {
  try { localStorage.setItem('name', this.value); } catch (e) {}
  network.emit('name:update', { name: this.value });
});

var ready = false;
function setReadyButton() {
  $('readyBtn').textContent = ready ? 'Hazır değilim' : 'Hazırım';
  $('readyBtn').classList.toggle('on', ready);
}
$('readyBtn').addEventListener('click', function () {
  ready = !ready;
  setReadyButton();
  network.emit('ready', { ready: ready });
});

function join() {
  network.emit('join', { name: $('name').value || savedName() });
}

network.connect().then(function () {
  join();
  // server restarted / connection dropped: rejoin the lobby
  network.socket.io.on('reconnect', function () { state = null; setMode('lobby'); join(); });
});

network.on('lobby:update', function (data) {
  var me = data.players.filter(function (p) { return p.id === network.id; })[0];
  if (me) { ready = me.ready; setReadyButton(); $('lobbyMsg').textContent = ''; }
  $('players').innerHTML =
    '<li class="sub">Oyuncular (' + data.players.length + '/' + C.MAX_PLAYERS + ') — en az ' + C.MIN_PLAYERS + ' kişi, herkes hazır olunca başlar</li>' +
    data.players.map(function (p, i) {
      var color = C.PLAYER_COLORS[i] || '#888';
      return '<li><span class="dot" style="background:' + color + '"></span>' +
        escapeHtml(p.name) + (p.id === network.id ? ' (sen)' : '') + (p.ready ? ' ✅' : ' ⏳') + '</li>';
    }).join('');
});
network.on('lobby:countdown', function (d) { $('countdown').textContent = d.seconds > 0 ? d.seconds : ''; });
network.on('lobby:full', function () { $('lobbyMsg').textContent = 'Lobi dolu (en fazla ' + C.MAX_PLAYERS + ' kişi).'; });

// ---------------------------------------------------------------- game events

function setState(s, reset) {
  if (reset) { renderPos = {}; lastCarrying = null; }
  state = s;
  var me = s.players[network.id];
  var carrying = me ? me.carrying : null;
  if (carrying && carrying !== lastCarrying) {
    var m = C.MUSHROOMS[carrying];
    toast('<span class="dot" style="background:' + m.color + '"></span>' + m.name + ' mantar: ' + m.desc);
  }
  lastCarrying = carrying;
}

network.on('game:start', function (s) {
  wasSpectator = false;
  $('countdown').textContent = '';
  setState(s, true);
  setMode('playing');
});
network.on('game:spectate', function (s) {
  wasSpectator = true;
  setState(s, true);
  setMode('spectating');
});
network.on('game:state', function (s) {
  if (mode === 'playing' || mode === 'spectating') setState(s);
});
network.on('game:event', function (e) {
  var who = coloredName(e.name, e.slot);
  if (e.kind === 'steal') {
    toast('🫳 ' + who + ', ' + coloredName(e.fromName, e.fromSlot) + ' kasasından çaldı!');
  } else if (e.kind === 'deposit') {
    toast('📦 ' + who + ' kasaya koydu (' + e.count + '/' + C.WIN_COUNT + ')');
  } else if (e.kind === 'left') {
    toast('👋 ' + who + ' oyundan ayrıldı');
  }
});

var backTimer = null;
network.on('game:end', function (r) {
  var title;
  if (r.winnerId && r.winnerId === network.id) title = '🏆 Kazandın!';
  else if (r.winnerName) title = escapeHtml(r.winnerName) + ' kazandı!';
  else title = 'Berabere';
  $('resultTitle').innerHTML = title;
  $('resultSub').textContent = r.reason === 'timeout' ? 'Süre doldu' : r.reason === 'abandoned' ? 'Rakipler oyundan ayrıldı' : '';
  $('scores').innerHTML = r.scores.map(function (s) {
    return '<li><span class="dot" style="background:' + C.PLAYER_COLORS[s.slot] + '"></span>' +
      escapeHtml(s.name) + (s.id === network.id ? ' (sen)' : '') + ' — ' + s.count + ' 🍄</li>';
  }).join('');
  setMode('result');
  clearTimeout(backTimer);
  backTimer = setTimeout(backToLobby, 10000);
});

function backToLobby() {
  clearTimeout(backTimer);
  if (mode !== 'result') return;
  state = null;
  setMode('lobby');
  if (wasSpectator) join();
}
$('backBtn').addEventListener('click', backToLobby);

// ---------------------------------------------------------------- input

function doAction() {
  if (mode !== 'playing') return;
  network.emit('action');
  actionBtn.pressedUntil = performance.now() + 150;
}

addEventListener('keydown', function (e) {
  if (e.target && e.target.tagName === 'INPUT') return;
  var k = e.key.toLowerCase();
  if (mode === 'playing' && (k === ' ' || k.indexOf('arrow') === 0)) e.preventDefault();
  if ((k === ' ' || k === 'e') && !e.repeat) doAction();
  keys[k] = true;
});
addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });
addEventListener('blur', function () { keys = {}; joy.id = null; });

var triedFullscreen = false;
function tryFullscreen() {
  if (triedFullscreen || !isTouch) return;
  triedFullscreen = true;
  var el = document.documentElement;
  var req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req) return;
  try {
    Promise.resolve(req.call(el)).then(function () {
      if (screen.orientation && screen.orientation.lock) return screen.orientation.lock('landscape');
    }).catch(function () {});
  } catch (e) {}
}

canvas.addEventListener('pointerdown', function (e) {
  if (mode !== 'playing') return;
  tryFullscreen();
  if (Math.hypot(e.clientX - actionBtn.x, e.clientY - actionBtn.y) <= actionBtn.r * 1.25) {
    doAction();
    return;
  }
  if (joy.id === null && e.clientX < view.w * 0.65) {
    joy.id = e.pointerId;
    joy.bx = joy.x = e.clientX;
    joy.by = joy.y = e.clientY;
  }
});
canvas.addEventListener('pointermove', function (e) {
  if (e.pointerId !== joy.id) return;
  var dx = e.clientX - joy.bx, dy = e.clientY - joy.by;
  var d = Math.hypot(dx, dy);
  if (d > joy.max) {
    // drag the base along so the stick never feels "stuck"
    joy.bx = e.clientX - dx / d * joy.max;
    joy.by = e.clientY - dy / d * joy.max;
  }
  joy.x = e.clientX;
  joy.y = e.clientY;
});
function endPointer(e) { if (e.pointerId === joy.id) joy.id = null; }
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

function currentInput() {
  var dx = 0, dy = 0;
  if (joy.id !== null) {
    dx = joy.x - joy.bx;
    dy = joy.y - joy.by;
    if (Math.hypot(dx, dy) < 10) dx = dy = 0;
  } else {
    dx = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0);
    dy = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.arrowup ? 1 : 0);
  }
  return { angle: Math.atan2(dy, dx), moving: dx !== 0 || dy !== 0 };
}

var lastSent = '';
setInterval(function () {
  if (mode !== 'playing') { lastSent = ''; return; }
  var inp = currentInput();
  var sig = inp.moving ? inp.angle.toFixed(2) : 'stop';
  if (sig !== lastSent) { network.emit('input', inp); lastSent = sig; }
}, 1000 / C.TICK_RATE);

// Mirrors server/game.js handleAction so the button can show what will happen.
function actionHint(me) {
  if (!me || !state) return null;
  var own = state.crates[me.slot];
  if (me.carrying) {
    return own && dist(me, own) <= C.CRATE_RADIUS ? 'Koy' : 'Bırak';
  }
  for (var i = 0; i < state.mushrooms.length; i++) {
    if (dist(me, state.mushrooms[i]) <= C.PLAYER_RADIUS + C.PICKUP_RANGE) return 'Al';
  }
  for (var j = 0; j < state.crates.length; j++) {
    var c = state.crates[j];
    if (c.slot !== me.slot && c.mushrooms.length && dist(me, c) <= C.CRATE_RADIUS) return 'Çal';
  }
  return null;
}

// ---------------------------------------------------------------- rendering

var lastFrame = performance.now();
function frame(t) {
  requestAnimationFrame(frame);
  var dt = Math.min((t - lastFrame) / 1000, 0.1);
  lastFrame = t;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#1c1917';
  ctx.fillRect(0, 0, view.w, view.h);
  if (!state) return;

  var k = 1 - Math.exp(-dt * 18);
  for (var id in state.players) {
    var p = state.players[id];
    var r = renderPos[id] || (renderPos[id] = { x: p.x, y: p.y });
    r.x += (p.x - r.x) * k;
    r.y += (p.y - r.y) * k;
  }

  var me = state.players[network.id];
  var hint = mode === 'playing' ? actionHint(me) : null;

  ctx.save();
  ctx.translate(view.ox, view.oy);
  ctx.scale(view.scale, view.scale);
  drawGround();
  drawCrates(me);
  drawGroundMushrooms(t);
  drawPlayers(t, me);
  if (hint && !isTouch && me) drawWorldHint(me, hint);
  ctx.restore();

  if (me && me.effects.blind && mode === 'playing') drawBlind(me);
  drawScoreboard(me);
  if (me) drawEffects(me);
  if (mode === 'spectating') drawLabel('İzleyici modu', view.w / 2, view.h - 20);
  if (mode === 'playing') drawControls(hint, t);
}
requestAnimationFrame(frame);

function drawGround() {
  ctx.fillStyle = '#4d7c0f';
  ctx.fillRect(0, 0, C.WORLD_WIDTH, C.WORLD_HEIGHT);
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (var x = 100; x < C.WORLD_WIDTH; x += 100) { ctx.moveTo(x, 0); ctx.lineTo(x, C.WORLD_HEIGHT); }
  for (var y = 100; y < C.WORLD_HEIGHT; y += 100) { ctx.moveTo(0, y); ctx.lineTo(C.WORLD_WIDTH, y); }
  ctx.stroke();
  ctx.strokeStyle = '#365314';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, C.WORLD_WIDTH - 10, C.WORLD_HEIGHT - 10);
}

function drawCrates(me) {
  for (var i = 0; i < state.crates.length; i++) {
    var c = state.crates[i];
    var color = C.PLAYER_COLORS[c.slot];
    var active = !!state.players[c.ownerId];

    // interaction zone
    ctx.globalAlpha = active ? 1 : 0.5;
    ctx.fillStyle = hexA(color, 0.18);
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.arc(c.x, c.y, C.CRATE_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    // wooden box
    var s = 64;
    ctx.fillStyle = '#92400e';
    roundRect(c.x - s / 2, c.y - s / 2, s, s, 6);
    ctx.fill();
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(c.x - s / 2, c.y - s / 6); ctx.lineTo(c.x + s / 2, c.y - s / 6);
    ctx.moveTo(c.x - s / 2, c.y + s / 6); ctx.lineTo(c.x + s / 2, c.y + s / 6);
    ctx.stroke();

    // stored mushrooms (top of the stack is stolen first)
    for (var j = 0; j < C.WIN_COUNT; j++) {
      var a = Math.PI + (j / (C.WIN_COUNT - 1)) * Math.PI;  // arc above the box
      var mx = c.x + Math.cos(a) * 52, my = c.y + Math.sin(a) * 40 + 18;
      if (j < c.mushrooms.length) drawMushroom(mx, my, 28, C.MUSHROOMS[c.mushrooms[j]].color);
      else {
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath(); ctx.arc(mx, my - 4, 7, 0, Math.PI * 2); ctx.fill();
      }
    }

    // label
    var label = c.ownerName + (me && c.ownerId === network.id ? ' (sen)' : '') + '  ' + c.mushrooms.length + '/' + C.WIN_COUNT;
    ctx.font = 'bold ' + worldFont(12, 20) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.strokeText(label, c.x, c.y + C.CRATE_RADIUS + 24);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, c.x, c.y + C.CRATE_RADIUS + 24);
    ctx.globalAlpha = 1;
  }
}

function drawGroundMushrooms(t) {
  for (var i = 0; i < state.mushrooms.length; i++) {
    var m = state.mushrooms[i];
    var bob = Math.sin(t / 300 + m.id) * 3;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(m.x, m.y + 18, 20, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    drawMushroom(m.x, m.y + bob, 46, C.MUSHROOMS[m.type].color);
  }
}

function drawPlayers(t, me) {
  var ids = Object.keys(state.players).sort(function (a, b) { return renderPos[a].y - renderPos[b].y; });
  for (var i = 0; i < ids.length; i++) {
    var id = ids[i];
    var p = state.players[id];
    var pos = renderPos[id];
    var isMe = id === network.id;
    var ghost = !!p.effects.ghost;
    var color = C.PLAYER_COLORS[p.slot];
    var R = C.PLAYER_RADIUS;

    if (ghost && !isMe) {
      // invisible — only the carried mushroom floats around
      if (p.carrying) drawMushroom(pos.x, pos.y - R - 8, 34, C.MUSHROOMS[p.carrying].color, 0.85);
      continue;
    }

    ctx.globalAlpha = ghost ? 0.35 : 1;

    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + R * 0.85, R * 0.9, R * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();

    // effect rings
    var types = Object.keys(p.effects);
    for (var e = 0; e < types.length; e++) {
      ctx.strokeStyle = C.MUSHROOMS[types[e]].color;
      ctx.lineWidth = 4;
      ctx.setLineDash([8, 8]);
      ctx.lineDashOffset = -t / 30;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, R + 8 + e * 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // body
    var wob = p.effects.dizzy ? Math.sin(t / 120) * 0.25 : 0;
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(wob);
    ctx.fillStyle = color;
    ctx.strokeStyle = isMe ? '#fff' : 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // eyes look where the player is heading
    var look = p.moving ? p.angle : Math.PI / 2;
    var lx = Math.cos(look) * 4, ly = Math.sin(look) * 4;
    for (var s = -1; s <= 1; s += 2) {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(s * 8, -4, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(s * 8 + lx * 0.6, -4 + ly * 0.6, 3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // carried mushroom on the back
    if (p.carrying) drawMushroom(pos.x, pos.y - R - 8, 34, C.MUSHROOMS[p.carrying].color);

    // name
    ctx.font = 'bold ' + worldFont(11, 16) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    var ny = pos.y - R - (p.carrying ? 44 : 10);
    ctx.strokeText(p.name, pos.x, ny);
    ctx.fillStyle = '#fff';
    ctx.fillText(p.name, pos.x, ny);
    ctx.globalAlpha = 1;
  }
}

function drawWorldHint(me, hint) {
  var pos = renderPos[network.id];
  var text = '[Boşluk] ' + hint;
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.textAlign = 'center';
  var w = ctx.measureText(text).width + 16;
  var y = pos.y + C.PLAYER_RADIUS + 22;
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  roundRect(pos.x - w / 2, y - 16, w, 24, 12);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillText(text, pos.x, y + 2);
}

function drawMushroom(x, y, s, color, alpha) {
  ctx.save();
  if (alpha !== undefined) ctx.globalAlpha *= alpha;
  // stem
  ctx.fillStyle = '#f5f5f4';
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = Math.max(1, s * 0.06);
  roundRect(x - s * 0.2, y - s * 0.15, s * 0.4, s * 0.55, s * 0.12);
  ctx.fill();
  ctx.stroke();
  // cap
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y - s * 0.1, s * 0.55, s * 0.45, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // spots
  ctx.fillStyle = isLight(color) ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.arc(x - s * 0.24, y - s * 0.28, s * 0.08, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + s * 0.08, y - s * 0.4, s * 0.1, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + s * 0.32, y - s * 0.2, s * 0.07, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawBlind(me) {
  var pos = renderPos[network.id];
  var sx = view.ox + pos.x * view.scale, sy = view.oy + pos.y * view.scale;
  var r = C.BLIND_RADIUS * view.scale;
  var g = ctx.createRadialGradient(sx, sy, r * 0.6, sx, sy, r);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.97)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(sx, sy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.97)';
  ctx.beginPath();
  ctx.rect(0, 0, view.w, view.h);
  ctx.arc(sx, sy, r, 0, Math.PI * 2, true);
  ctx.fill('evenodd');
}

// Scoreboard: one pill per crate + timer, across the top of the screen.
function drawScoreboard(me) {
  var fs = Math.max(12, Math.min(16, view.h * 0.038));
  var h = fs + 12, gap = 6, y = 6;
  ctx.font = '600 ' + fs + 'px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  var items = state.crates.map(function (c) {
    var carrying = state.players[c.ownerId] && state.players[c.ownerId].carrying;
    return {
      text: c.ownerName + ' ' + c.mushrooms.length + '/' + C.WIN_COUNT + (carrying ? ' +🍄' : ''),
      color: C.PLAYER_COLORS[c.slot],
      me: c.ownerId === network.id,
      gone: !state.players[c.ownerId],
    };
  });
  var mm = Math.floor(state.timer / 60), ss = state.timer % 60;
  items.push({ text: '⏱ ' + mm + ':' + (ss < 10 ? '0' : '') + ss, color: null });

  var widths = items.map(function (it) { return ctx.measureText(it.text).width + (it.color ? 30 : 20); });
  var total = widths.reduce(function (a, b) { return a + b; }, 0) + gap * (items.length - 1);
  var x = (view.w - total) / 2;
  for (var i = 0; i < items.length; i++) {
    var it = items[i], w = widths[i];
    ctx.globalAlpha = it.gone ? 0.45 : 1;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    roundRect(x, y, w, h, h / 2);
    ctx.fill();
    if (it.me) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); }
    var tx = x + 10;
    if (it.color) {
      ctx.fillStyle = it.color;
      ctx.beginPath(); ctx.arc(x + 15, y + h / 2, 6, 0, Math.PI * 2); ctx.fill();
      tx = x + 25;
    }
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.fillText(it.text, tx, y + h / 2 + 1);
    x += w + gap;
  }
  ctx.globalAlpha = 1;
  ctx.textBaseline = 'alphabetic';
}

// Active effects on me, bottom-center.
function drawEffects(me) {
  var types = Object.keys(me.effects);
  if (!types.length) return;
  var fs = Math.max(12, Math.min(16, view.h * 0.038));
  ctx.font = '600 ' + fs + 'px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  var h = fs + 12, gap = 6;
  var texts = types.map(function (t) { return C.MUSHROOMS[t].name + ' ' + Math.ceil(me.effects[t] / 1000) + 's'; });
  var widths = texts.map(function (s) { return ctx.measureText(s).width + 30; });
  var total = widths.reduce(function (a, b) { return a + b; }, 0) + gap * (texts.length - 1);
  var x = (view.w - total) / 2, y = view.h - h - 8;
  for (var i = 0; i < types.length; i++) {
    var color = C.MUSHROOMS[types[i]].color;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    roundRect(x, y, widths[i], h, h / 2);
    ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x + 15, y + h / 2, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.fillText(texts[i], x + 25, y + h / 2 + 1);
    x += widths[i] + gap;
  }
  ctx.textBaseline = 'alphabetic';
}

function drawControls(hint, t) {
  if (joy.id !== null) {
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(joy.bx, joy.by, joy.max, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.arc(joy.x, joy.y, joy.max * 0.42, 0, Math.PI * 2); ctx.fill();
  }
  if (!isTouch) return;
  var pressed = t < actionBtn.pressedUntil;
  ctx.fillStyle = hint ? (pressed ? 'rgba(22,163,74,0.95)' : 'rgba(22,163,74,0.75)') : 'rgba(255,255,255,0.18)';
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(actionBtn.x, actionBtn.y, actionBtn.r * (pressed ? 0.92 : 1), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold ' + Math.round(actionBtn.r * 0.42) + 'px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(hint || '🍄', actionBtn.x, actionBtn.y + 1);
  ctx.textBaseline = 'alphabetic';
}

function drawLabel(text, x, y) {
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText(text, x, y);
}

// ---------------------------------------------------------------- helpers

function toast(html) {
  var el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = html;
  var box = $('toasts');
  box.appendChild(el);
  while (box.children.length > 3) box.removeChild(box.firstChild);
  setTimeout(function () { el.style.opacity = '0'; }, 2600);
  setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 3100);
}

function coloredName(name, slot) {
  return '<b style="color:' + (C.PLAYER_COLORS[slot] || '#fff') + '">' + escapeHtml(name) + '</b>';
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
  ctx.rect(x, y, w, h);
}

// Font size in world units that renders at least `screenPx` on screen.
function worldFont(screenPx, minWorld) {
  return Math.round(Math.max(minWorld, screenPx / view.scale));
}

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

function isLight(hex) {
  var n = parseInt(hex.slice(1), 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 180;
}

function hexA(hex, a) {
  var n = parseInt(hex.slice(1), 16);
  return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
