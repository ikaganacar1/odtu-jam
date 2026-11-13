// Mantar Kapışması — client. No image/audio assets: everything is drawn on canvas.
var C = CONSTANTS;
var $ = function (id) { return document.getElementById(id); };
var canvas = $('game');
var ctx = canvas.getContext('2d');

var dpr = 1;
var view = { w: 0, h: 0 };
var cam = { x: 0, y: 0, scale: 1 };
var state = null;          // latest server snapshot
var renderPos = {};        // id -> smoothed {x, y}
var mode = 'lobby';        // lobby | playing | spectating | result
var wasSpectator = false;
var keys = {};
var joy = { id: null, bx: 0, by: 0, x: 0, y: 0, max: 60 };
var actionBtn = { x: 0, y: 0, r: 46, pressedUntil: 0 };
var isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
var lastCarrying = null;

// juice
var shake = { mag: 0 };
var particles = [];        // {x, y, vx, vy, life, max, color, size}
var floaters = [];         // {x, y, text, life, color}
var flashUntil = {};       // playerId -> time (ms) the hit flash ends
var decor = null;          // static map decoration, built per map radius

// ---------------------------------------------------------------- layout

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  view.w = innerWidth;
  view.h = innerHeight;
  canvas.width = Math.round(view.w * dpr);
  canvas.height = Math.round(view.h * dpr);
  canvas.style.width = view.w + 'px';
  canvas.style.height = view.h + 'px';
  actionBtn.r = Math.max(34, Math.min(58, view.h * 0.12));
  actionBtn.x = view.w - actionBtn.r - 16;
  actionBtn.y = view.h * 0.62;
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

function shroomHtml(color, extra) {
  return '<div class="shroom" style="--c:' + color + ';' + (extra || '') + '"></div>';
}

(function buildLobbyDecor() {
  var types = Object.keys(C.MUSHROOMS);
  var html = '';
  for (var i = 0; i < 14; i++) {
    var color = C.MUSHROOMS[types[i % types.length]].color;
    html += shroomHtml(color,
      'left:' + (Math.random() * 96) + '%;top:' + (Math.random() * 92) + '%;' +
      '--s:' + Math.round(18 + Math.random() * 34) + 'px;--d:' + (3 + Math.random() * 4).toFixed(1) + 's;' +
      '--delay:-' + (Math.random() * 5).toFixed(1) + 's;--r:' + Math.round(Math.random() * 16 - 8) + 'deg');
  }
  $('decor').innerHTML = html;
  $('legend').innerHTML = types.map(function (t) {
    var m = C.MUSHROOMS[t];
    return '<div class="lg">' + shroomHtml(m.color) + '<div><b>' + m.name + '</b><span>' + m.desc + '</span></div></div>';
  }).join('');
})();

function savedName() { try { return localStorage.getItem('name') || ''; } catch (e) { return ''; } }
$('name').value = savedName();
$('name').addEventListener('change', function () {
  try { localStorage.setItem('name', this.value); } catch (e) {}
  network.emit('name:update', { name: this.value });
});
$('name').addEventListener('keydown', function (e) { if (e.key === 'Enter') this.blur(); });

var ready = false;
function setReadyButton() {
  $('readyBtn').textContent = ready ? 'Bekle' : 'Hazırım';
  $('readyBtn').classList.toggle('on', ready);
  $('readyBtn').classList.toggle('pulse', !ready);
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
  $('playerCount').textContent = data.players.length + ' / ' + C.MAX_PLAYERS;
  var html = data.players.map(function (p, i) {
    var color = C.PLAYER_COLORS[i] || '#888';
    var initial = escapeHtml((p.name || '?').trim().charAt(0).toUpperCase());
    return '<div class="chip' + (p.ready ? ' ready' : '') + (p.id === network.id ? ' me' : '') + '">' +
      '<span class="avatar" style="background:' + color + '">' + initial + '</span>' +
      '<span class="nm">' + escapeHtml(p.name) + (p.id === network.id ? ' (sen)' : '') + '</span>' +
      '<span class="st">' + (p.ready ? '✅' : '⏳') + '</span></div>';
  }).join('');
  for (var k = data.players.length; k < Math.max(C.MIN_PLAYERS, Math.min(data.players.length + 1, C.MAX_PLAYERS)); k++) {
    html += '<div class="chip empty"><span class="avatar" style="background:#333"></span><span class="nm">Bekleniyor…</span></div>';
  }
  $('players').innerHTML = html;
  if (data.players.length < C.MIN_PLAYERS) $('lobbyMsg').textContent = 'En az ' + C.MIN_PLAYERS + ' oyuncu gerekli. Herkes hazır olunca başlar.';
});
network.on('lobby:countdown', function (d) {
  var el = $('countdown');
  if (d.seconds > 0) {
    el.classList.remove('hidden');
    el.innerHTML = '<span>' + d.seconds + '</span>';
  } else {
    el.classList.add('hidden');
  }
});
network.on('lobby:full', function () { $('lobbyMsg').textContent = 'Lobi dolu (en fazla ' + C.MAX_PLAYERS + ' kişi).'; });

// ---------------------------------------------------------------- game events

function setState(s, reset) {
  if (reset) { renderPos = {}; lastCarrying = null; particles = []; floaters = []; decor = null; }
  state = s;
  if (!decor || decor.radius !== s.mapRadius) decor = buildDecor(s.mapRadius);
  var me = s.players[network.id];
  var carrying = me ? me.carrying : null;
  if (carrying && carrying !== lastCarrying) {
    var m = C.MUSHROOMS[carrying];
    toast('<span class="dot" style="background:' + m.color + '"></span>' + m.name + ' mantar: ' + m.desc);
    addShake(4);
    burst(me.x, me.y - C.PLAYER_RADIUS, m.color, 10, 160);
  }
  lastCarrying = carrying;
}

network.on('game:start', function (s) {
  wasSpectator = false;
  $('countdown').classList.add('hidden');
  setState(s, true);
  setMode('playing');
  addShake(10);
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
  var me = network.id;
  var t = performance.now();
  if (e.kind === 'hit') {
    flashUntil[e.target] = t + 140;
    burst(e.x, e.y, '#fde047', 12, 260);
    floaters.push({ x: e.x, y: e.y - 50, text: e.hits + '/' + C.TACKLE_HITS, life: 0.8, color: '#fde047' });
    if (e.target === me) addShake(11);
    else if (e.by === me) addShake(7);
  } else if (e.kind === 'snatch') {
    var tp = state && state.players[e.target];
    if (tp) { burst(tp.x, tp.y, '#fde047', 26, 380); flashUntil[e.target] = t + 220; }
    toast('🥊 ' + coloredName(e.name, e.slot) + ', ' + coloredName(e.targetName, e.targetSlot) + ' adlı oyuncunun mantarını kaptı!');
    if (e.target === me) addShake(20);
    else if (e.by === me) addShake(14);
  } else if (e.kind === 'steal') {
    toast('🫳 ' + coloredName(e.name, e.slot) + ', ' + coloredName(e.fromName, e.fromSlot) + ' kasasından çaldı!');
    if (e.from === me) addShake(14);
    else if (e.by === me) addShake(7);
  } else if (e.kind === 'deposit') {
    var crate = state && state.crates[e.toSlot];
    if (crate) burst(crate.x, crate.y, C.MUSHROOMS[e.type].color, 16, 240);
    if (e.to === e.by) {
      toast('📦 ' + coloredName(e.name, e.slot) + ' kasaya koydu (' + e.count + '/' + C.WIN_COUNT + ')');
    } else {
      toast('🎁 ' + coloredName(e.name, e.slot) + ', ' + coloredName(e.toName, e.toSlot) + ' kasasına mantar koydu (' + e.count + '/' + C.WIN_COUNT + ')');
    }
    if (e.by === me) addShake(6);
    else if (e.to === me) addShake(5);
  } else if (e.kind === 'left') {
    toast('👋 ' + coloredName(e.name, e.slot) + ' oyundan ayrıldı');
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
  $('scores').innerHTML = r.scores.map(function (s, i) {
    return '<li class="' + (i === 0 && r.winnerId ? 'first' : '') + '">' +
      '<span class="avatar" style="background:' + C.PLAYER_COLORS[s.slot] + '">' + escapeHtml((s.name || '?').charAt(0).toUpperCase()) + '</span>' +
      escapeHtml(s.name) + (s.id === network.id ? ' (sen)' : '') + '<span class="cnt">' + s.count + ' 🍄</span></li>';
  }).join('');
  addShake(r.winnerId === network.id ? 18 : 10);
  setTimeout(function () { setMode('result'); }, 700);   // let the final shake play
  clearTimeout(backTimer);
  backTimer = setTimeout(backToLobby, 12000);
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
  if (Math.hypot(e.clientX - actionBtn.x, e.clientY - actionBtn.y) <= actionBtn.r * 1.3) {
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

function crateAt(p) {
  for (var i = 0; i < state.crates.length; i++) {
    if (dist(p, state.crates[i]) <= C.CRATE_RADIUS) return state.crates[i];
  }
  return null;
}

// Mirrors server/game.js handleAction so the button can show what will happen.
function actionHint(me) {
  if (!me || !state) return null;
  if (me.carrying) {
    var c = crateAt(me);
    if (!c) return 'Bırak';
    return c.slot === me.slot ? 'Koy' : 'Ona koy';
  }
  for (var i = 0; i < state.mushrooms.length; i++) {
    if (dist(me, state.mushrooms[i]) <= C.PLAYER_RADIUS + C.PICKUP_RANGE) return 'Al';
  }
  var bestId = null, bestD = C.TACKLE_RANGE;
  for (var id in state.players) {
    var o = state.players[id];
    if (id === network.id || !o.carrying) continue;
    var d = dist(me, o);
    if (d <= bestD) { bestD = d; bestId = id; }
  }
  if (bestId) {
    var hits = me.tackle && me.tackle.target === bestId ? me.tackle.hits : 0;
    return 'Vur ' + (hits + 1) + '/' + C.TACKLE_HITS;
  }
  var cr = crateAt(me);
  if (cr && cr.slot !== me.slot && cr.mushrooms.length) return 'Çal';
  return null;
}

// ---------------------------------------------------------------- juice

function addShake(m) { shake.mag = Math.min(28, Math.max(shake.mag, m)); }

function burst(x, y, color, n, speed) {
  for (var i = 0; i < n; i++) {
    var a = Math.random() * Math.PI * 2;
    var v = speed * (0.4 + Math.random() * 0.6);
    var life = 0.35 + Math.random() * 0.35;
    particles.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: life, max: life, color: color, size: 4 + Math.random() * 5 });
  }
}

// Deterministic scatter of grass tufts, stones and flowers so movement reads
// clearly with the follow camera.
function buildDecor(radius) {
  var seed = radius * 9301 + 49297;
  function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
  var items = [];
  var count = Math.round(radius * radius / 7000);
  for (var i = 0; i < count; i++) {
    var r = Math.sqrt(rnd()) * (radius - 30), a = rnd() * Math.PI * 2;
    var k = rnd();
    items.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, kind: k < 0.6 ? 'grass' : k < 0.85 ? 'stone' : 'flower', s: 0.7 + rnd() * 0.8, c: rnd() });
  }
  return { radius: radius, items: items };
}

// ---------------------------------------------------------------- rendering

var lastFrame = performance.now();
function frame(t) {
  requestAnimationFrame(frame);
  var dt = Math.min((t - lastFrame) / 1000, 0.1);
  lastFrame = t;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0a0f09';
  ctx.fillRect(0, 0, view.w, view.h);
  if (!state) return;

  var k = 1 - Math.exp(-dt * 18);
  for (var id in state.players) {
    var p = state.players[id];
    var r = renderPos[id] || (renderPos[id] = { x: p.x, y: p.y });
    r.x += (p.x - r.x) * k;
    r.y += (p.y - r.y) * k;
  }
  updateJuice(dt);

  var me = state.players[network.id];
  var myPos = me ? renderPos[network.id] : null;
  var playing = mode === 'playing' && me;

  // camera: follow me; spectators see the whole map
  if (playing || (mode === 'result' && myPos)) {
    cam.scale = view.h / C.CAMERA_VIEW_HEIGHT;
    cam.x = myPos.x;
    cam.y = myPos.y;
  } else {
    cam.scale = Math.min(view.w, view.h) / (state.mapRadius * 2.1);
    cam.x = 0;
    cam.y = 0;
  }
  var sx = (Math.random() * 2 - 1) * shake.mag;
  var sy = (Math.random() * 2 - 1) * shake.mag;

  // Only the Kör (blind) mushroom limits sight; otherwise the follow camera
  // itself is what limits how much of the big map you see.
  var blind = !!(playing && me.effects.blind);

  ctx.save();
  ctx.translate(view.w / 2 + sx, view.h / 2 + sy);
  ctx.scale(cam.scale, cam.scale);
  ctx.translate(-cam.x, -cam.y);

  drawMap();
  drawCrates();
  drawGroundMushrooms(t, blind ? myPos : null, C.BLIND_RADIUS);
  drawPlayers(t, blind ? myPos : null, C.BLIND_RADIUS);
  drawParticles();
  var hint = playing ? actionHint(me) : null;
  if (hint && !isTouch) drawWorldHint(hint);
  ctx.restore();

  if (blind) drawFog(view.w / 2 + sx, view.h / 2 + sy, C.BLIND_RADIUS * cam.scale);
  if (playing) drawCrateArrow(me, myPos);
  drawTimer();
  drawScoreboard();
  if (me) drawEffects(me);
  if (mode === 'spectating') drawLabel('İzleyici modu', view.w / 2, view.h - 20);
  if (mode === 'playing') drawControls(hint, t);
}
requestAnimationFrame(frame);

function updateJuice(dt) {
  shake.mag *= Math.exp(-dt * 9);
  if (shake.mag < 0.3) shake.mag = 0;
  for (var i = particles.length - 1; i >= 0; i--) {
    var q = particles[i];
    q.life -= dt;
    if (q.life <= 0) { particles.splice(i, 1); continue; }
    q.x += q.vx * dt; q.y += q.vy * dt;
    q.vx *= 0.9; q.vy *= 0.9;
  }
  for (var j = floaters.length - 1; j >= 0; j--) {
    floaters[j].life -= dt;
    floaters[j].y -= 60 * dt;
    if (floaters[j].life <= 0) floaters.splice(j, 1);
  }
}

function inView(x, y, pad) {
  var hw = view.w / 2 / cam.scale + pad, hh = view.h / 2 / cam.scale + pad;
  return Math.abs(x - cam.x) < hw && Math.abs(y - cam.y) < hh;
}

function drawMap() {
  var R = state.mapRadius;
  // outer rim
  ctx.fillStyle = '#1f2e12';
  ctx.beginPath(); ctx.arc(0, 0, R + 40, 0, Math.PI * 2); ctx.fill();
  // field
  var g = ctx.createRadialGradient(0, 0, R * 0.1, 0, 0, R);
  g.addColorStop(0, '#5b8f1c');
  g.addColorStop(1, '#3f6b12');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
  // decor
  var items = decor.items;
  for (var i = 0; i < items.length; i++) {
    var d = items[i];
    if (!inView(d.x, d.y, 30)) continue;
    if (d.kind === 'grass') {
      ctx.strokeStyle = 'rgba(190, 242, 100, 0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(d.x - 7 * d.s, d.y); ctx.lineTo(d.x - 10 * d.s, d.y - 12 * d.s);
      ctx.moveTo(d.x, d.y); ctx.lineTo(d.x, d.y - 16 * d.s);
      ctx.moveTo(d.x + 7 * d.s, d.y); ctx.lineTo(d.x + 10 * d.s, d.y - 12 * d.s);
      ctx.stroke();
    } else if (d.kind === 'stone') {
      ctx.fillStyle = 'rgba(30, 41, 22, 0.45)';
      ctx.beginPath(); ctx.ellipse(d.x, d.y, 14 * d.s, 9 * d.s, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = d.c < 0.5 ? '#fef08a' : '#fbcfe8';
      ctx.beginPath(); ctx.arc(d.x, d.y, 4 * d.s, 0, Math.PI * 2); ctx.fill();
    }
  }
  // border
  ctx.strokeStyle = '#2b4a0e';
  ctx.lineWidth = 14;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
}

function drawCrates() {
  for (var i = 0; i < state.crates.length; i++) {
    var c = state.crates[i];
    if (!inView(c.x, c.y, 150)) continue;
    var color = C.PLAYER_COLORS[c.slot];
    var active = !!state.players[c.ownerId];
    var mine = c.ownerId === network.id;

    ctx.globalAlpha = active ? 1 : 0.5;
    ctx.fillStyle = hexA(color, 0.18);
    ctx.strokeStyle = color;
    ctx.lineWidth = mine ? 6 : 4;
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
      var a = Math.PI + (j / (C.WIN_COUNT - 1)) * Math.PI;
      var mx = c.x + Math.cos(a) * 54, my = c.y + Math.sin(a) * 42 + 18;
      if (j < c.mushrooms.length) drawMushroom(mx, my, 28, C.MUSHROOMS[c.mushrooms[j]].color);
      else {
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath(); ctx.arc(mx, my - 4, 7, 0, Math.PI * 2); ctx.fill();
      }
    }

    var label = c.ownerName + (mine ? ' (sen)' : '') + '  ' + c.mushrooms.length + '/' + C.WIN_COUNT;
    outlinedText(label, c.x, c.y + C.CRATE_RADIUS + 26, worldFont(12, 20), '#fff');
    ctx.globalAlpha = 1;
  }
}

function canSee(from, x, y, vision) {
  return !from || Math.hypot(x - from.x, y - from.y) <= vision + 40;
}

function drawGroundMushrooms(t, from, vision) {
  for (var i = 0; i < state.mushrooms.length; i++) {
    var m = state.mushrooms[i];
    if (!canSee(from, m.x, m.y, vision) || !inView(m.x, m.y, 40)) continue;
    var bob = Math.sin(t / 300 + m.id) * 3;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(m.x, m.y + 18, 20, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    drawMushroom(m.x, m.y + bob, 46, C.MUSHROOMS[m.type].color);
  }
}

function drawPlayers(t, from, vision) {
  // who is being hit, by how much
  var hitsOn = {};
  for (var hid in state.players) {
    var tk = state.players[hid].tackle;
    if (tk) hitsOn[tk.target] = Math.max(hitsOn[tk.target] || 0, tk.hits);
  }

  var ids = Object.keys(state.players).sort(function (a, b) { return renderPos[a].y - renderPos[b].y; });
  for (var i = 0; i < ids.length; i++) {
    var id = ids[i];
    var p = state.players[id];
    var pos = renderPos[id];
    var isMe = id === network.id;
    if (!isMe && !canSee(from, pos.x, pos.y, vision)) continue;
    if (!inView(pos.x, pos.y, 80)) continue;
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

    // body (squashes + flashes white when hit)
    var flashing = flashUntil[id] && t < flashUntil[id];
    var wob = p.effects.dizzy ? Math.sin(t / 120) * 0.25 : 0;
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(wob);
    if (flashing) ctx.scale(1.18, 0.85);
    ctx.fillStyle = flashing ? '#fff' : color;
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
      if (flashing) {
        ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('x', s * 8, 0);
      } else {
        ctx.beginPath(); ctx.arc(s * 8 + lx * 0.6, -4 + ly * 0.6, 3, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();

    if (p.carrying) drawMushroom(pos.x, pos.y - R - 8, 34, C.MUSHROOMS[p.carrying].color);

    // tackle progress pips over the victim
    if (hitsOn[id]) {
      for (var h = 0; h < C.TACKLE_HITS; h++) {
        ctx.fillStyle = h < hitsOn[id] ? '#fde047' : 'rgba(0,0,0,0.45)';
        ctx.beginPath();
        ctx.arc(pos.x + (h - (C.TACKLE_HITS - 1) / 2) * 16, pos.y + R + 16, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    var ny = pos.y - R - (p.carrying ? 46 : 12);
    outlinedText(p.name, pos.x, ny, worldFont(11, 16), '#fff');
    ctx.globalAlpha = 1;
  }
}

function drawParticles() {
  for (var i = 0; i < particles.length; i++) {
    var q = particles[i];
    ctx.globalAlpha = Math.max(0, q.life / q.max);
    ctx.fillStyle = q.color;
    ctx.beginPath(); ctx.arc(q.x, q.y, q.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (var j = 0; j < floaters.length; j++) {
    var f = floaters[j];
    ctx.globalAlpha = Math.min(1, f.life * 2);
    outlinedText(f.text, f.x, f.y, worldFont(16, 30), f.color);
  }
  ctx.globalAlpha = 1;
}

function drawWorldHint(hint) {
  var pos = renderPos[network.id];
  var text = '[Boşluk] ' + hint;
  var fs = worldFont(12, 18);
  ctx.font = 'bold ' + fs + 'px Fredoka, system-ui, sans-serif';
  ctx.textAlign = 'center';
  var w = ctx.measureText(text).width + 16;
  var y = pos.y + C.PLAYER_RADIUS + 34;
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  roundRect(pos.x - w / 2, y - fs, w, fs * 1.4, fs * 0.7);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillText(text, pos.x, y + 1);
}

function drawMushroom(x, y, s, color, alpha) {
  ctx.save();
  if (alpha !== undefined) ctx.globalAlpha *= alpha;
  ctx.fillStyle = '#f5f5f4';
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = Math.max(1, s * 0.06);
  roundRect(x - s * 0.2, y - s * 0.15, s * 0.4, s * 0.55, s * 0.12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y - s * 0.1, s * 0.55, s * 0.45, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = isLight(color) ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.arc(x - s * 0.24, y - s * 0.28, s * 0.08, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + s * 0.08, y - s * 0.4, s * 0.1, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + s * 0.32, y - s * 0.2, s * 0.07, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// Darkness outside a small circle around the player (Kör mushroom).
function drawFog(cx, cy, r) {
  var alpha = 0.97;
  var g = ctx.createRadialGradient(cx, cy, r * 0.7, cx, cy, r);
  g.addColorStop(0, 'rgba(4,8,4,0)');
  g.addColorStop(1, 'rgba(4,8,4,' + alpha + ')');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(4,8,4,' + alpha + ')';
  ctx.beginPath();
  ctx.rect(0, 0, view.w, view.h);
  ctx.arc(cx, cy, r, 0, Math.PI * 2, true);
  ctx.fill('evenodd');
}

// Arrow at the screen edge pointing to my crate when it's off-screen.
function drawCrateArrow(me, myPos) {
  var c = state.crates[me.slot];
  if (!c) return;
  var dx = c.x - myPos.x, dy = c.y - myPos.y;
  var d = Math.hypot(dx, dy);
  var hw = view.w / 2 / cam.scale, hh = view.h / 2 / cam.scale;
  if (Math.abs(dx) < hw - 40 && Math.abs(dy) < hh - 40) return;   // crate is on screen
  var a = Math.atan2(dy, dx);
  // intersect the direction with a rectangle inset from the screen edges
  var ix = view.w / 2 - 34, iy = view.h / 2 - 34;
  var k = Math.min(ix / Math.abs(Math.cos(a) || 1e-6), iy / Math.abs(Math.sin(a) || 1e-6));
  var x = view.w / 2 + Math.cos(a) * k, y = view.h / 2 + Math.sin(a) * k;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.fillStyle = C.PLAYER_COLORS[me.slot];
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(14, 0); ctx.lineTo(-8, -10); ctx.lineTo(-4, 0); ctx.lineTo(-8, 10);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.font = '600 11px Fredoka, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText('📦 ' + Math.round(d / 100) + 'm', x - Math.cos(a) * 26, y - Math.sin(a) * 26 + 4);
}

function hudFont() { return Math.max(12, Math.min(16, view.h * 0.036)); }

function drawTimer() {
  var fs = hudFont() + 2;
  var mm = Math.floor(state.timer / 60), ss = state.timer % 60;
  var text = '⏱ ' + mm + ':' + (ss < 10 ? '0' : '') + ss;
  ctx.font = '700 ' + fs + 'px Fredoka, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  var w = ctx.measureText(text).width + 24, h = fs + 14;
  ctx.fillStyle = state.timer <= 20 ? 'rgba(185,28,28,0.85)' : 'rgba(0,0,0,0.6)';
  roundRect(view.w / 2 - w / 2, 6, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.fillText(text, view.w / 2, 6 + h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
}

// Scoreboard: compact list, top-left, sorted by crate count.
function drawScoreboard() {
  var fs = hudFont() - 1;
  var rowH = fs + 7;
  var rows = state.crates.slice().sort(function (a, b) { return b.mushrooms.length - a.mushrooms.length; });
  var maxRows = Math.max(3, Math.floor((view.h * 0.6) / rowH));
  rows = rows.slice(0, maxRows);
  ctx.font = '600 ' + fs + 'px Fredoka, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  var w = 0;
  var texts = rows.map(function (c) {
    var name = c.ownerName.length > 10 ? c.ownerName.slice(0, 9) + '…' : c.ownerName;
    w = Math.max(w, ctx.measureText(name).width);
    return name;
  });
  var colCount = w + 26;
  var panelW = colCount + 54, panelH = rows.length * rowH + 10;
  var x0 = 8, y0 = 8;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  roundRect(x0, y0, panelW, panelH, 10);
  ctx.fill();
  for (var i = 0; i < rows.length; i++) {
    var c = rows[i];
    var y = y0 + 5 + rowH * i + rowH / 2;
    var gone = !state.players[c.ownerId];
    var p = state.players[c.ownerId];
    ctx.globalAlpha = gone ? 0.45 : 1;
    if (c.ownerId === network.id) {
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      roundRect(x0 + 3, y - rowH / 2 + 1, panelW - 6, rowH - 2, 6);
      ctx.fill();
    }
    ctx.fillStyle = C.PLAYER_COLORS[c.slot];
    ctx.beginPath(); ctx.arc(x0 + 13, y, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.fillText(texts[i], x0 + 24, y + 1);
    ctx.textAlign = 'right';
    ctx.fillText(c.mushrooms.length + '/' + C.WIN_COUNT, x0 + panelW - 22, y + 1);
    if (p && p.carrying) {
      ctx.fillStyle = C.MUSHROOMS[p.carrying].color;
      ctx.beginPath(); ctx.arc(x0 + panelW - 11, y, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  ctx.textBaseline = 'alphabetic';
}

// Active effects on me, bottom-center.
function drawEffects(me) {
  var types = Object.keys(me.effects);
  if (!types.length) return;
  var fs = hudFont();
  ctx.font = '600 ' + fs + 'px Fredoka, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  var h = fs + 12, gap = 6;
  var texts = types.map(function (t) { return C.MUSHROOMS[t].name + ': ' + C.MUSHROOMS[t].desc; });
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
  var hitting = hint && hint.indexOf('Vur') === 0;
  ctx.fillStyle = !hint ? 'rgba(255,255,255,0.18)'
    : hitting ? (pressed ? 'rgba(234,88,12,0.95)' : 'rgba(234,88,12,0.8)')
    : (pressed ? 'rgba(101,163,13,0.95)' : 'rgba(101,163,13,0.8)');
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(actionBtn.x, actionBtn.y, actionBtn.r * (pressed ? 0.9 : 1), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff';
  var label = hint || '🍄';
  var fs = Math.round(actionBtn.r * (label.length > 6 ? 0.3 : 0.4));
  ctx.font = '700 ' + fs + 'px Fredoka, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, actionBtn.x, actionBtn.y + 1);
  ctx.textBaseline = 'alphabetic';
}

function drawLabel(text, x, y) {
  ctx.font = '600 15px Fredoka, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText(text, x, y);
}

// ---------------------------------------------------------------- helpers

function outlinedText(text, x, y, size, color) {
  ctx.font = 'bold ' + size + 'px Fredoka, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = Math.max(3, size * 0.22);
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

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
  return Math.round(Math.max(minWorld, screenPx / cam.scale));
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
