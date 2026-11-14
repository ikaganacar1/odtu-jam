// Game feel — pure presentation, no game rules. Loaded after main.js and uses
// its globals (state, renderPos, ctx, cam, view, particles, ...).
//
//  - dust puffs while running / turning hard
//  - mushrooms fly in an arc (ground → back, back → crate, crate → thief, victim → snatcher)
//  - camera gently leads the movement, small punch on big hits, slight pull-out during the rush
//  - per-mushroom visuals: speed afterimages, slow footprints, reverse edge wave,
//    ghost shimmer
//  - tension: danger pulse when you're about to be snatched, leader crate glow,
//    animated scoreboard
//  - big moments: "BAŞLA!" at the start, slow-motion zoom + confetti on a win
//  - haptics: short phone vibrations on events that involve me (Android)

var vel = {};              // id -> smoothed velocity (world units / s)
var lastPos = {};
var lastDir = {};
var dustClock = {};
var stepClock = {};
var afterimgs = {};        // id -> [{x, y, life}]
var afterClock = {};
var flyers = [];           // mushrooms in flight
var flyingTo = {};         // playerId -> number of mushrooms flying onto their back
var crateBump = {};        // side -> time the crate was last hit by a mushroom
var decals = [];           // footprints
var camFx = { lx: 0, ly: 0, zoom: 1, punch: 0 };
var scoreRows = {};        // side -> { y, bump, count }
var bigText = null;        // { text, t0, dur, color }
var slowmo = 1;            // < 1 during the win moment
var winFocus = null;       // { x, y } the camera glides to after a win

var FLY_TIME = 380;
var frameDt = 0.016;       // last frame's dt (set by main.js), used by the scoreboard animation        // ms a mushroom takes to fly

function resetFeel() {
  vel = {}; lastPos = {}; lastDir = {}; dustClock = {}; stepClock = {};
  afterimgs = {}; afterClock = {}; flyers = []; flyingTo = {}; crateBump = {};
  decals = []; camFx = { lx: 0, ly: 0, zoom: 1, punch: 0 }; scoreRows = {};
  slowmo = 1; winFocus = null;
}

// ---------------------------------------------------------------- per frame

function updateFeel(t, dt) {
  updateWalkSound();
  for (var id in state.players) {
    var p = playerView(id), r = renderPos[id];
    if (!r) continue;
    var lp = lastPos[id] || { x: r.x, y: r.y };
    var v = vel[id] || (vel[id] = { x: 0, y: 0 });
    if (dt > 0) {
      var k = 1 - Math.exp(-dt * 12);
      v.x += ((r.x - lp.x) / dt - v.x) * k;
      v.y += ((r.y - lp.y) / dt - v.y) * k;
    }
    lastPos[id] = { x: r.x, y: r.y };
    var speed = Math.hypot(v.x, v.y);
    var trail = afterimgs[id] || (afterimgs[id] = []);
    for (var i = trail.length - 1; i >= 0; i--) { trail[i].life -= dt; if (trail[i].life <= 0) trail.splice(i, 1); }
    if (p.away || p.dashing || !playerFxVisible(id)) continue;

    // dust: regular puffs while running, a burst on a sharp turn
    if (speed > 120) {
      var dir = Math.atan2(v.y, v.x);
      if (lastDir[id] !== undefined && speed > 150) {
        var turn = Math.abs(Math.atan2(Math.sin(dir - lastDir[id]), Math.cos(dir - lastDir[id])));
        if (turn > 1.2) dustPuff(r.x, r.y, v, 6, id);
      }
      lastDir[id] = dir;
      dustClock[id] = (dustClock[id] || 0) + dt;
      if (dustClock[id] >= 0.11) { dustClock[id] = 0; dustPuff(r.x, r.y, v, 1 + (Math.random() < 0.5 ? 1 : 0), id); }
    }

    // speed mushroom: afterimages
    if (p.carrying === 'speed' && speed > 60) {
      afterClock[id] = (afterClock[id] || 0) + dt;
      if (afterClock[id] >= 0.045) {
        afterClock[id] = 0;
        trail.push({ x: r.x, y: r.y, life: 0.25 });
        if (trail.length > 6) trail.shift();
      }
    }

    // slow mushroom: heavy footprints (and a thud for me)
    if (p.carrying === 'slow' && speed > 30) {
      stepClock[id] = (stepClock[id] || 0) + dt;
      if (stepClock[id] >= 0.24) {
        stepClock[id] = 0;
        var side = (decals.length % 2 ? 1 : -1) * 8;
        var ang = Math.atan2(v.y, v.x);
        decals.push({ owner: id, x: r.x - Math.sin(ang) * side, y: r.y + C.PLAYER_RADIUS * 0.7 + Math.cos(ang) * side, ang: ang, life: 1.6, max: 1.6 });
        if (id === network.id) addShake(1.6);
      }
    }
  }
  for (var d = decals.length - 1; d >= 0; d--) { decals[d].life -= dt; if (decals[d].life <= 0) decals.splice(d, 1); }
  if (decals.length > 80) decals.splice(0, decals.length - 80);

  camFx.punch *= Math.exp(-dt * 7);
  if (slowmo < 1 && !winFocus) slowmo = Math.min(1, slowmo + dt);
}

function dustPuff(x, y, v, n, owner) {
  for (var i = 0; i < n; i++) {
    var life = 0.35 + Math.random() * 0.25;
    particles.push({
      owner: owner, x: x + (Math.random() - 0.5) * 14, y: y + C.PLAYER_RADIUS * 0.8,
      vx: -v.x * 0.15 + (Math.random() - 0.5) * 60, vy: -v.y * 0.15 - 20 - Math.random() * 30,
      life: life, max: life, color: 'rgba(222, 214, 180, 0.55)', size: 4 + Math.random() * 4,
    });
  }
}

// Camera: follow me, lead in the movement direction, zoom punch on big hits,
// pull out a bit during the rush, wobble when carrying a dizzy mushroom.
function feelCamera(me, myPos, t, dt) {
  // Gentle look-ahead in the movement direction. Kept small and slow so it
  // doesn't swing around; turned off while the movement itself is erratic
  // (Ters / Sarhoş), where following it made the camera lurch.
  var v = vel[network.id] || { x: 0, y: 0 };
  var erratic = me && (me.carrying === 'reverse' || me.carrying === 'dizzy');
  var lead = 0.15, maxLead = 55;
  var tx = 0, ty = 0;
  if (!erratic) {
    tx = v.x * lead; ty = v.y * lead;
    var len = Math.hypot(tx, ty);
    if (len > maxLead) { tx *= maxLead / len; ty *= maxLead / len; }
  }
  var k = 1 - Math.exp(-dt * 1.6);
  camFx.lx += (tx - camFx.lx) * k;
  camFx.ly += (ty - camFx.ly) * k;
  var zoomTarget = state.rush ? 0.95 : 1;
  camFx.zoom += (zoomTarget - camFx.zoom) * (1 - Math.exp(-dt * 1.5));
  return {
    x: myPos.x + camFx.lx,
    y: myPos.y + camFx.ly,
    scale: view.h / C.CAMERA_VIEW_HEIGHT * camFx.zoom * (1 + camFx.punch),
    rot: 0,   // no camera roll (the Sarhoş wobble made people dizzy for real)
  };
}

// After a win the camera glides to the winning crate and zooms in.
function winCamera(dt) {
  var k = 1 - Math.exp(-dt * 3);
  cam.x += (winFocus.x - cam.x) * k;
  cam.y += (winFocus.y - cam.y) * k;
  var target = view.h / C.CAMERA_VIEW_HEIGHT * 1.35;
  cam.scale += (target - cam.scale) * k;
}

// ---------------------------------------------------------------- flying mushrooms

// from/to: a player id (their back) or a point {x, y}
function flyMushroom(type, from, to, onArrive) {
  var f = { type: type, from: from, to: to, t0: performance.now(), stateAtStart: state, onArrive: onArrive };
  if (typeof to === 'string') flyingTo[to] = (flyingTo[to] || 0) + 1;
  flyers.push(f);
}

function flyPoint(end) {
  if (typeof end === 'string') {
    var r = renderPos[end];
    return r ? { x: r.x, y: r.y - C.PLAYER_RADIUS - 8 } : null;
  }
  return end;
}

function drawFlyers(t) {
  for (var i = flyers.length - 1; i >= 0; i--) {
    var f = flyers[i];
    var u = Math.min(1, (t - f.t0) / FLY_TIME);
    var a = flyPoint(f.from), b = flyPoint(f.to);
    var cancelled = typeof f.to === 'string' && state !== f.stateAtStart &&
      (!state.players[f.to] || state.players[f.to].carrying !== f.type);
    if (u >= 1 || !a || !b || cancelled) {
      flyers.splice(i, 1);
      if (typeof f.to === 'string') flyingTo[f.to] = Math.max(0, (flyingTo[f.to] || 1) - 1);
      if (!cancelled && f.onArrive && b) f.onArrive(b);
      continue;
    }
    if ((typeof f.from === 'string' && !playerFxVisible(f.from)) ||
        (typeof f.to === 'string' && !playerFxVisible(f.to))) continue;
    if (!f.fromFixed) f.fromFixed = { x: a.x, y: a.y };   // launch point stays put
    a = f.fromFixed;
    var e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    var x = a.x + (b.x - a.x) * e;
    var y = a.y + (b.y - a.y) * e - Math.sin(Math.PI * u) * 70;
    var spin = Math.sin(u * Math.PI * 2) * 0.4;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(spin);
    drawShroom(f.type, 0, 0, 36 + Math.sin(Math.PI * u) * 10);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- haptics

// Short phone vibrations on events that involve me. Android browsers support
// navigator.vibrate; iOS Safari doesn't (calls are simply ignored there).
var lastBuzzAt = 0;
function buzz(pattern) {
  if (!isTouch || !navigator.vibrate || document.hidden) return;
  var now = performance.now();
  if (now - lastBuzzAt < 80) return;            // don't stack buzzes
  lastBuzzAt = now;
  try { navigator.vibrate(pattern); } catch (e) {}
}

function hapticEvent(e) {
  var me = network.id;
  var mine = function (side) { var c = state && state.crates[side]; return !!c && c.members.indexOf(me) >= 0; };
  if (e.kind === 'pickup' && e.by === me) buzz(15);
  else if (e.kind === 'deposit') {
    if (e.by === me) buzz([20, 40, 20]);
    else if (mine(e.toSide)) buzz(15);
  } else if (e.kind === 'steal') {
    if (e.by === me) buzz(25);
    else if ((e.members || []).indexOf(me) >= 0) buzz([60, 40, 60]);
  } else if (e.kind === 'hit') {
    if (e.target === me) buzz(e.hits >= 2 ? 55 : 35);
    else if (e.by === me) buzz(15);
  } else if (e.kind === 'snatch') {
    if (e.target === me) buzz([80, 50, 120]);
    else if (e.by === me) buzz(40);
  } else if (e.kind === 'dashHit') {
    if (e.target === me) buzz(120);
    else if (e.by === me) buzz(50);
  } else if (e.kind === 'rush') {
    buzz([40, 60, 40]);
  }
}

// ---------------------------------------------------------------- sound

// Delivered sound effects (client/assets/sounds, trimmed + level-matched AAC).
// Positional: volume falls off with distance from me (or the camera for
// spectators) and is panned left/right. Muting is remembered per device.
var SOUND_V = 1;
var SOUND_FILES = ['countdown', 'dash', 'equip', 'mantarspawn', 'mushroom_place_base',
  'punch', 'steal', 'stun', 'unequip', 'victory', 'walk'];
var SOUND_RANGE = 1000;                 // world units: beyond this a sound is silent
var audio = { ctx: null, master: null, buffers: {}, muted: false, walk: null, walkGain: null };

(function initAudio() {
  try { audio.muted = localStorage.getItem('muted') === '1'; } catch (e) {}
  var AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AC || typeof fetch === 'undefined') return;   // no Web Audio (or tests): stay silent
  try { audio.ctx = new AC(); } catch (e) { return; }
  audio.master = audio.ctx.createGain();
  audio.master.gain.value = audio.muted ? 0 : 0.8;
  audio.master.connect(audio.ctx.destination);
  SOUND_FILES.forEach(function (name) {
    fetch('assets/sounds/' + name + '.m4a?v=' + SOUND_V)
      .then(function (r) { return r.arrayBuffer(); })
      .then(function (buf) {
        return new Promise(function (resolve, reject) {
          var p = audio.ctx.decodeAudioData(buf, resolve, reject);   // old Safari: callbacks only
          if (p && p.then) p.then(resolve, reject);
        });
      })
      .then(function (b) { audio.buffers[name] = b; })
      .catch(function () {});
  });
  // browsers only start audio after a user gesture
  var unlock = function () { if (audio.ctx.state === 'suspended') audio.ctx.resume(); };
  addEventListener('pointerdown', unlock, true);
  addEventListener('keydown', unlock, true);
})();

function listenerPos() {
  if (state && renderPos[network.id]) return renderPos[network.id];
  return { x: cam.x, y: cam.y };
}

// play(name, volume) for UI sounds, play(name, volume, x, y) for world sounds
function playSound(name, vol, x, y) {
  if (!audio.ctx || audio.muted || audio.ctx.state !== 'running' || !audio.buffers[name]) return;
  var v = vol === undefined ? 1 : vol, pan = 0;
  if (x !== undefined) {
    var L = listenerPos();
    var d = Math.hypot(x - L.x, y - L.y);
    v *= Math.max(0, 1 - d / SOUND_RANGE);
    pan = Math.max(-1, Math.min(1, (x - L.x) / 700)) * 0.6;
  }
  if (v < 0.04) return;
  var src = audio.ctx.createBufferSource();
  src.buffer = audio.buffers[name];
  var g = audio.ctx.createGain();
  g.gain.value = v;
  src.connect(g);
  var out = g;
  if (pan && audio.ctx.createStereoPanner) {
    var pn = audio.ctx.createStereoPanner();
    pn.pan.value = pan;
    g.connect(pn);
    out = pn;
  }
  out.connect(audio.master);
  src.start();
}

// footsteps loop while my own character walks
function updateWalkSound() {
  if (!audio.ctx || audio.ctx.state !== 'running' || !audio.buffers.walk) return;
  var me = state && state.players[network.id];
  var v = vel[network.id];
  var walking = mode === 'playing' && me && !me.dashing && !(me.stun > 0) && v && Math.hypot(v.x, v.y) > 60;
  if (walking && !audio.walk) {
    audio.walkGain = audio.ctx.createGain();
    audio.walkGain.gain.value = 0.35;
    audio.walkGain.connect(audio.master);
    audio.walk = audio.ctx.createBufferSource();
    audio.walk.buffer = audio.buffers.walk;
    audio.walk.loop = true;
    audio.walk.connect(audio.walkGain);
    audio.walk.start();
  } else if (!walking && audio.walk) {
    try { audio.walk.stop(); } catch (e) {}
    audio.walk = null;
  }
}

function setMuted(m) {
  audio.muted = m;
  try { localStorage.setItem('muted', m ? '1' : '0'); } catch (e) {}
  if (audio.master) audio.master.gain.value = m ? 0 : 0.8;
  if (m && audio.walk) { try { audio.walk.stop(); } catch (e) {} audio.walk = null; }
  if (typeof renderMuteButtons === 'function') renderMuteButtons();
}

// main.js loads before this file, so the buttons get their initial label here
if (typeof renderMuteButtons === 'function') renderMuteButtons();

function soundEvent(e) {
  var me = network.id;
  if (e.kind === 'pickup') playSound('equip', 0.9, e.x, e.y);
  else if (e.kind === 'drop') playSound('unequip', 0.9, e.x, e.y);
  else if (e.kind === 'steal') {
    var c = state && state.crates[e.fromSide];
    if (c) playSound('steal', (e.members || []).indexOf(me) >= 0 ? 1 : 0.9, c.x, c.y);
  } else if (e.kind === 'hit') playSound('punch', 0.8, e.x, e.y);
  else if (e.kind === 'snatch') {
    var tp = renderPos[e.target] || (state && state.players[e.target]);
    if (tp) { playSound('punch', 1, tp.x, tp.y); playSound('steal', 0.8, tp.x, tp.y); playSound('stun', 0.7, tp.x, tp.y); }
  } else if (e.kind === 'dash') playSound('dash', 0.8, e.x, e.y);
  else if (e.kind === 'dashHit') { playSound('punch', 0.9, e.x, e.y); playSound('stun', 0.8, e.x, e.y); }
  else if (e.kind === 'spawn') playSound('mantarspawn', e.hot ? 0.6 : 0.5, e.x, e.y);
}

// Called from main.js for every game:event.
function feelEvent(e) {
  var me = network.id;
  hapticEvent(e);
  soundEvent(e);
  if (e.kind === 'pickup') {
    flyMushroom(e.type, { x: e.x, y: e.y }, e.by);
  } else if (e.kind === 'deposit') {
    var crate = state && state.crates[e.toSide];
    if (!crate) return;
    var color = C.MUSHROOMS[e.type].color;
    flyMushroom(e.type, e.by, { x: crate.x, y: crate.y - 10 }, function () {
      crateBump[e.toSide] = performance.now();
      playSound('mushroom_place_base', 1, crate.x, crate.y);
      burst(crate.x, crate.y, color, 16, 240);
      floaters.push({ x: crate.x, y: crate.y - 70, text: '+1', life: 0.9, color: '#fde047' });
    });
  } else if (e.kind === 'steal') {
    var c = state && state.crates[e.fromSide];
    if (!c) return;
    crateBump[e.fromSide] = performance.now();
    flyMushroom(e.type, { x: c.x, y: c.y - 10 }, e.by);
    floaters.push({ x: c.x, y: c.y - 70, text: '−1', life: 0.9, color: '#f87171' });
  } else if (e.kind === 'snatch') {
    flyMushroom(e.type, e.target, e.by);
    if (e.by === me || e.target === me) camFx.punch = Math.max(camFx.punch, 0.05);
  } else if (e.kind === 'dashHit') {
    if (e.by === me || e.target === me) camFx.punch = Math.max(camFx.punch, 0.04);
  }
}

// ---------------------------------------------------------------- world-space visuals

function drawDecals() {
  for (var i = 0; i < decals.length; i++) {
    var d = decals[i];
    if (!inView(d.x, d.y, 20) || (d.owner && !playerFxVisible(d.owner))) continue;
    ctx.globalAlpha = 0.35 * (d.life / d.max);
    ctx.fillStyle = '#1c1917';
    ctx.beginPath(); ctx.ellipse(d.x, d.y, 9, 6, d.ang, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawAfterimages() {
  for (var id in afterimgs) {
    var p = playerView(id);
    if (!p || !afterimgs[id].length) continue;
    if (!playerFxVisible(id)) continue;
    var color = playerColor(p);
    for (var i = 0; i < afterimgs[id].length; i++) {
      var a = afterimgs[id][i];
      ctx.globalAlpha = 0.28 * (a.life / 0.25);
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(a.x, a.y, C.PLAYER_RADIUS * 0.95, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// Crate squash when a mushroom lands in / leaves it.
function crateScale(side, t) {
  var b = crateBump[side];
  if (!b) return 1;
  var u = (t - b) / 350;
  if (u >= 1) return 1;
  return 1 + Math.sin(u * Math.PI) * 0.18 * (1 - u);
}

// Pulsing glow around a crate that is one mushroom from winning.
function drawLeaderGlow(c, t) {
  if (c.mushrooms.length < state.winCount - 1) return;
  var pulse = 0.5 + 0.5 * Math.sin(t / 160);
  ctx.strokeStyle = 'rgba(250, 204, 21, ' + (0.35 + pulse * 0.45) + ')';
  ctx.lineWidth = 8 + pulse * 6;
  ctx.beginPath(); ctx.arc(c.x, c.y, C.CRATE_RADIUS + 14 + pulse * 6, 0, Math.PI * 2); ctx.stroke();
}

// ---------------------------------------------------------------- screen-space overlays

function edgeGlow(rgb, alpha) {
  if (alpha <= 0.01) return;
  var r = Math.hypot(view.w, view.h) / 2;
  var g = ctx.createRadialGradient(view.w / 2, view.h / 2, r * 0.55, view.w / 2, view.h / 2, r);
  g.addColorStop(0, 'rgba(' + rgb + ',0)');
  g.addColorStop(1, 'rgba(' + rgb + ',' + alpha + ')');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, view.w, view.h);
}

function drawScreenFx(me, t, playing) {
  if (playing) {
    // danger: an enemy is about to snatch my mushroom
    var worst = 0;
    if (me.carrying) {
      for (var id in state.players) {
        var tk = state.players[id].tackle;
        if (tk && tk.target === network.id) worst = Math.max(worst, tk.hits);
      }
    }
    if (worst > 0) {
      var beat = Math.pow(Math.max(0, Math.sin(t / (worst >= 2 ? 110 : 180))), 4);
      edgeGlow('220,38,38', (worst >= 2 ? 0.55 : 0.3) * (0.4 + beat * 0.6));
    }
    if (me.carrying === 'reverse') edgeGlow('168,85,247', 0.28 + 0.12 * Math.sin(t / 140));
    if (state.rush) edgeGlow('185,28,28', 0.12 + 0.1 * Math.max(0, Math.sin(t / 300)));
  }
  if (bigText) drawBigText(t);
}

function showBigText(text, color) {
  bigText = { text: text, t0: performance.now(), dur: 1100, color: color || '#fde047' };
}

function drawBigText(t) {
  var u = (t - bigText.t0) / bigText.dur;
  if (u >= 1) { bigText = null; return; }
  var scale = u < 0.15 ? 2 - (u / 0.15) : 1 + (u - 0.15) * 0.15;
  var alpha = u > 0.7 ? 1 - (u - 0.7) / 0.3 : Math.min(1, u * 6);
  var fs = Math.round(Math.min(view.w, view.h) * 0.22 * scale);
  ctx.save();
  ctx.globalAlpha = Math.max(0, alpha);
  ctx.font = '700 ' + fs + 'px Fredoka, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(6, fs * 0.08);
  ctx.strokeStyle = 'rgba(0,0,0,0.65)';
  ctx.strokeText(bigText.text, view.w / 2, view.h * 0.42);
  ctx.fillStyle = bigText.color;
  ctx.fillText(bigText.text, view.w / 2, view.h * 0.42);
  ctx.restore();
}

// ---------------------------------------------------------------- big moments

function startWinMoment(r) {
  var crate = state && r.winnerSide !== null && r.winnerSide !== undefined ? state.crates[r.winnerSide] : null;
  if (!crate) return false;
  winFocus = { x: crate.x, y: crate.y };
  slowmo = 0.3;
  confetti(crate.x, crate.y);
  setTimeout(function () { confetti(crate.x, crate.y); }, 450);
  showBigText(r.winnerIds && r.winnerIds.indexOf(network.id) >= 0 ? 'KAZANDIN!' : (r.winnerName || '') + '!', '#fde047');
  return true;
}

function confetti(x, y) {
  var colors = ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#e879f9', '#f97316', '#ffffff'];
  for (var i = 0; i < 70; i++) {
    var a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
    var v = 350 + Math.random() * 450;
    var life = 1.4 + Math.random() * 0.8;
    particles.push({
      x: x, y: y - 20, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: life, max: life, color: colors[i % colors.length], size: 4 + Math.random() * 4,
      gravity: 700, rect: true, spin: Math.random() * 6,
    });
  }
}

// ---------------------------------------------------------------- scoreboard animation

// Smoothly slides rows to their new rank and bumps a row whose count changed.
function scoreRowAnim(side, index, count, rowH, dt) {
  var s = scoreRows[side];
  if (!s) s = scoreRows[side] = { y: index * rowH, bump: 0, count: count };
  if (count !== s.count) { s.bump = 1; s.count = count; }
  s.y += (index * rowH - s.y) * (1 - Math.exp(-dt * 10));
  s.bump *= Math.exp(-dt * 5);
  return s;
}
