// Mantar Kapışması — client. No image/audio assets: everything is drawn on canvas.
var C = CONSTANTS;
var $ = function (id) { return document.getElementById(id); };
var canvas = $('game');
var ctx = canvas.getContext('2d');

var dpr = 1;
var view = { w: 0, h: 0 };
var cam = { x: 0, y: 0, scale: 1 };
var state = null;          // latest server snapshot
var renderPos = {};        // id -> rendered {x, y}
var interp = {};           // id -> {fx, fy, tx, ty, t0}: move linearly from the last rendered spot to the newest server spot over one tick
var terrain = { bushes: [], muds: [] };   // static map features, sent once with game:start / game:spectate
var mode = 'lobby';        // lobby | playing | spectating | result
var lobbyMode = 'ffa';     // game mode chosen in the lobby: ffa | teams
var wasSpectator = false;
var keys = {};
var joy = { id: null, bx: 0, by: 0, x: 0, y: 0, max: 60 };
var actionBtn = { x: 0, y: 0, r: 46, pressedUntil: 0 };
var dashBtn = { x: 0, y: 0, r: 34, pressedUntil: 0 };
var isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
var lastCarrying = null;
var transferSound = false;
var effectTones = {speed:[520,780],slow:[380,250],reverse:[630,420,630],blind:[370,215],ghost:[660,990],dizzy:[420,590,490]};
var motion = new MotionClient();
var roundEnded = false;

// juice
var shake = { mag: 0, x: 0, y: 0 };
var particles = [];        // {x, y, vx, vy, life, max, color, size}
var MAX_PARTICLES = 300;
var trailClock = {};       // id -> seconds since last dash-trail particle
var floaters = [];         // {x, y, text, life, color}
var hooks = [];            // {from, to, life} hook line from hitter to carrier
var combatReaction = {};
var flashUntil = {};       // playerId -> time (ms) the hit flash ends
var bubbles = {};          // playerId -> {emoji, until} automatic emotes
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
  actionBtn.y = view.h * 0.55;
  dashBtn.r = Math.round(actionBtn.r * 0.72);
  dashBtn.x = actionBtn.x - actionBtn.r * 0.55;
  dashBtn.y = actionBtn.y + actionBtn.r + dashBtn.r + 10;
  joy.max = Math.max(40, Math.min(70, view.h * 0.14));
}
addEventListener('resize', resize);
resize();

function setMode(m) {
  document.body.classList.toggle('match-active', m === 'playing' || m === 'spectating');
  if (m !== 'playing') {
    document.body.classList.remove('ghost-view');
    window.gameSound?.walking(false);
  }
  mode = m;
  $('lobby').classList.toggle('hidden', m !== 'lobby');
  $('result').classList.toggle('hidden', m !== 'result');
  if (m !== 'playing') { joy.id = null; keys = {}; }
  if (m === 'lobby' || m === 'result') motion.reset();
}

// ---------------------------------------------------------------- fullscreen

// Browsers only allow fullscreen from a user gesture, so we request it on the
// first tap anywhere (lobby included) and again whenever the player taps after
// leaving fullscreen. iOS Safari has no fullscreen API: "Add to Home Screen"
// (manifest.json / apple-mobile-web-app-capable) gives a fullscreen app there.
function isFullscreen() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
function tryFullscreen() {
  if (!isTouch || isFullscreen()) return;
  var el = document.documentElement;
  var req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req) return;
  try {
    Promise.resolve(req.call(el, { navigationUI: 'hide' })).then(function () {
      if (screen.orientation && screen.orientation.lock) return screen.orientation.lock('landscape');
    }).catch(function () {});
  } catch (e) {}
}
// Requested on click/pointerup (not pointerdown): entering fullscreen reflows the
// page, and doing that mid-tap made the tapped lobby button miss its click.
document.addEventListener('click', function (e) {
  if (e.target && e.target.tagName === 'INPUT') return;   // don't fight the keyboard
  tryFullscreen();
});
canvas.addEventListener('pointerup', tryFullscreen);

// ---------------------------------------------------------------- artwork

// Hand-drawn art in client/assets (trimmed + resized WebP). Until an image has
// loaded (or if it fails) the old vector drawing is used as a fallback.
var ART_V = 1;
var ART = { mushrooms: {}, bushes: [] };
function artImage(file) {
  if (typeof Image === 'undefined') return null;   // non-browser (tests): vector fallback
  var im = new Image();
  im.src = 'assets/' + file + '.webp?v=' + ART_V;
  return im;
}
Object.keys(C.MUSHROOMS).forEach(function (t) { ART.mushrooms[t] = artImage('mushroom-' + t); });
ART.bushes = [artImage('bush-1'), artImage('bush-2')];
ART.grass = artImage('grass');
var grassPattern = null;
var GRASS_TILE = 1400;  // world units one grass tile covers (big = less visible repetition)
function artReady(im) { return !!im && im.complete && im.naturalWidth > 0; }
function artSrc(type) { return 'assets/mushroom-' + type + '.webp?v=' + ART_V; }

// ---------------------------------------------------------------- lobby

(function buildLobbyDecor() {
  var types = Object.keys(C.MUSHROOMS);
  var html = '';
  for (var i = 0; i < 12; i++) {
    html += '<img class="shroom-img" alt="" src="' + artSrc(types[i % types.length]) + '" style="' +
      'left:' + (Math.random() * 94) + '%;top:' + (Math.random() * 88) + '%;' +
      '--s:' + Math.round(26 + Math.random() * 38) + 'px;--d:' + (3 + Math.random() * 4).toFixed(1) + 's;' +
      '--delay:-' + (Math.random() * 5).toFixed(1) + 's;--r:' + Math.round(Math.random() * 16 - 8) + 'deg">';
  }
  $('decor').innerHTML = html;
  $('legend').innerHTML = types.map(function (t) {
    var m = C.MUSHROOMS[t];
    return '<div class="lg"><img class="lg-img" alt="" src="' + artSrc(t) + '"><div><b>' + m.name + '</b><span>' + m.desc + '</span></div></div>';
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
var amSpectator = false;
function setReadyButton() {
  $('readyBtn').textContent = amSpectator ? 'İzliyorsun' : ready ? 'Bekle' : 'Hazırım';
  $('readyBtn').classList.toggle('on', ready && !amSpectator);
  $('readyBtn').classList.toggle('pulse', !ready && !amSpectator);
  $('readyBtn').disabled = amSpectator;
}
// team picker: data-team = "0" | "1" | "auto" | "spec"
Array.prototype.forEach.call(document.querySelectorAll('[data-team]'), function (btn) {
  btn.addEventListener('click', function () {
    var v = btn.getAttribute('data-team');
    if (v === 'spec') network.emit('spectate:set', { spectator: true });
    else network.emit('team:set', { team: v === 'auto' ? null : Number(v) });
  });
});
$('readyBtn').addEventListener('click', function () {
  if (amSpectator) return;
  window.gameSound?.play(ready ? 'click' : 'ready');
  ready = !ready;
  setReadyButton();
  network.emit('ready', { ready: ready });
});
Array.prototype.forEach.call(document.querySelectorAll('[data-mode]'), function (btn) {
  btn.addEventListener('click', function () { network.emit('mode:set', { mode: btn.getAttribute('data-mode') }); });
});

// Persistent id so a dropped player (page reload, network blip) gets their
// spot back in a running round.
var token = (function () {
  var t = null;
  // sessionStorage: survives a reload of this tab but isn't shared between tabs
  try { t = sessionStorage.getItem('pid'); } catch (e) {}
  if (!t || !/^[A-Za-z0-9_-]{8,64}$/.test(t)) {
    t = (Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).slice(0, 24);
    try { sessionStorage.setItem('pid', t); } catch (e) {}
  }
  return t;
})();

// Settings of the current round (sent with game:start / spectate / rejoin).
var gameCfg = null;
function gcfg(key) { return (gameCfg || C.defaultSettings())[key]; }
function tackleHits() { return gcfg('tackleHits'); }

// ---- persistent profile (this device only)
function loadProfile() {
  var p = null;
  try { p = JSON.parse(localStorage.getItem('profile') || 'null'); } catch (e) {}
  var base = { games: 0, wins: 0, deposits: 0, steals: 0, snatches: 0, dashHits: 0, best: 0 };
  if (!p || typeof p !== 'object') return base;
  for (var k in base) if (typeof p[k] === 'number' && isFinite(p[k])) base[k] = p[k];
  return base;
}
function saveProfile(p) { try { localStorage.setItem('profile', JSON.stringify(p)); } catch (e) {} }
var profile = loadProfile();

// Badge shown next to names in the lobby, from games played / won.
function profileBadge(p) {
  if (!p) return '';
  if (p.wins >= 25) return 'Efsane';
  if (p.wins >= 10) return 'Usta';
  if (p.games >= 5) return 'Toplayıcı';
  return 'Çaylak';
}
function badgeTitle(p) { return p ? p.games + ' oyun, ' + p.wins + ' galibiyet' : ''; }

function renderProfile() {
  var p = profile;
  $('profileBox').innerHTML = '<span class="tag">' + profileBadge(p) + '</span><b>Profilin</b> · ' + p.games + ' oyun · ' + p.wins + ' galibiyet' +
    (p.games ? ' (%' + Math.round(p.wins / p.games * 100) + ')' : '') + ' · ' + p.steals + ' çalma · ' + p.snatches + ' kapma · ' + p.dashHits + ' dash';
}
renderProfile();

var joinedThisPage = false;
var characterNames = ['Şirine', 'Ceren', 'İsmail', 'Caner', 'Özge', 'Eren'];
var characterPicker = $('characterPicker');
if (characterPicker) {
  for (var character = 0; character < 6; character++) {
    var button = document.createElement('button');
    button.type = 'button';
    button.dataset.character = character;
    button.setAttribute('aria-label', characterNames[character]);
    button.setAttribute('aria-pressed', 'false');
    var portrait = document.createElement('img');
    portrait.src = 'art/characters/' + character + '-preview.webp';
    portrait.alt = '';
    button.appendChild(portrait);
    var label = document.createElement("span");
    label.textContent = characterNames[character];
    button.appendChild(label);
    characterPicker.appendChild(button);
    button.addEventListener('click', function () {
      network.emit('character:set', { character: Number(this.dataset.character) });
    });
  }
}

function join() {
  network.emit('join', { name: $('name').value || savedName(), token: token, freshPage: !joinedThisPage, profile: { games: profile.games, wins: profile.wins } });
  joinedThisPage = true;
  // re-login after a reload / reconnect if this tab already logged in as admin
  var pw = null;
  try { pw = sessionStorage.getItem('adminpw'); } catch (e) {}
  if (pw && C.isAdminName($('name').value || savedName())) network.emit('admin:login', { password: pw });
}

// ---- admin login (admin name + password; the server checks the password)
var amAdminNow = false;
function updateAdminRow() {
  $('adminRow').classList.toggle('hidden', amAdminNow || !C.isAdminName($('name').value));
  if (!amAdminNow && !C.isAdminName($('name').value)) $('adminMsg').textContent = '';
}
$('name').addEventListener('input', updateAdminRow);
$('adminBtn').addEventListener('click', function () {
  var pw = $('adminPw').value;
  if (!pw) return;
  $('adminPw').dataset.pending = pw;
  network.emit('admin:login', { password: pw });
});
$('adminPw').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('adminBtn').click(); });
network.on('admin:login', function (r) {
  if (r.ok) {
    var pw = $('adminPw').dataset.pending;
    if (pw) { try { sessionStorage.setItem('adminpw', pw); } catch (e) {} }
    $('adminPw').value = '';
    $('adminMsg').textContent = 'Adminsin: oyuncu kartlarındaki "İzle" ile izleyiciye alabilir, "At" ile lobiden atabilirsin.';
  } else {
    try { sessionStorage.removeItem('adminpw'); } catch (e) {}
    $('adminMsg').textContent = r.locked ? 'Çok fazla yanlış deneme. Sayfayı yenile.' : 'Admin şifresi yanlış.';
  }
});
updateAdminRow();

network.connect().catch(function () {}); // Socket.IO keeps retrying after a temporary failure.
network.on('connect', function () {
  clearTimeout(backTimer); clearTimeout(resultTimer);
  state = null; motion.reset(); lastSent = '';
  setMode('lobby');
  join();
});
network.on('disconnect', function () {
  clearTimeout(backTimer); clearTimeout(resultTimer);
  state = null; motion.reset(); lastSent = '';
  setMode('lobby');
  if (!kicked) $('lobbyMsg').textContent = 'Bağlantı kesildi, yeniden bağlanılıyor…';
});

network.on('lobby:update', function (data) {
  window.lobbyConnection = data;
  window.applyConnectionMode?.(data);
  window.lobbyView = data.view;
  window.applyLobbyView?.(data.view);
  lobbyMode = data.mode || 'ffa';
  var minPlayers = data.minPlayers || C.MIN_PLAYERS;
  Array.prototype.forEach.call(document.querySelectorAll('[data-mode]'), function (btn) {
    btn.classList.toggle('active', btn.getAttribute('data-mode') === lobbyMode);
  });
  var me = data.players.filter(function (p) { return p.id === network.id; })[0];
  if (me) { ready = me.ready; amSpectator = me.spectator; setReadyButton(); $('lobbyMsg').textContent = ''; }
  // my team picker state
  var myPick = !me ? null : me.spectator ? 'spec' : me.team === null ? 'auto' : String(me.team);
  Array.prototype.forEach.call(document.querySelectorAll('[data-team]'), function (btn) {
    var v = btn.getAttribute('data-team');
    btn.classList.toggle('active', v === myPick);
    btn.classList.toggle('hidden', lobbyMode !== 'teams' && (v === '0' || v === '1'));
  });
  var amAdmin = !!(me && me.admin);
  amAdminNow = amAdmin;
  updateAdminRow();
  var players = data.players.filter(function (p) { return !p.spectator; });
  var specs = data.players.filter(function (p) { return p.spectator; });
  $('playerCount').textContent = players.length + ' / ' + C.MAX_PLAYERS;
  function chip(p, color) {
    var initial = escapeHtml((p.name || '?').trim().charAt(0).toUpperCase());
    return '<div class="chip' + (p.ready ? ' ready' : '') + (p.id === network.id ? ' me' : '') + '">' +
      '<span class="avatar" style="background:' + color + '">' + initial + '</span>' +
      // name on top, small tags (admin, rank, auto team) underneath so narrow chips don't cut the name
      '<span class="nm"><span class="nmtext">' + escapeHtml(p.name) + (p.id === network.id ? ' (sen)' : '') + '</span>' +
      '<span class="tags">' + (p.admin ? '<span class="tag admin">admin</span>' : '') +
      (p.profile ? '<span class="tag" title="' + badgeTitle(p.profile) + '">' + profileBadge(p.profile) + '</span>' : '') +
      (lobbyMode === 'teams' && p.team === null && !p.spectator ? '<span class="tag">oto</span>' : '') + '</span></span>' +
      '<span class="st' + (p.spectator ? ' spec' : p.ready ? ' on' : '') + '" title="' + (p.spectator ? 'İzleyici' : p.ready ? 'Hazır' : 'Bekliyor') + '"></span>' + adminTools(p) + '</div>';
  }
  // admin-only buttons on other players' chips: move to/from spectators, kick
  function adminTools(p) {
    if (!amAdmin || p.id === network.id) return '';
    return '<span class="adm">' +
      '<button data-adm-spec="' + p.id + '" data-val="' + (!p.spectator) + '" title="' + (p.spectator ? 'Oyuncu yap' : 'İzleyiciye al') + '">' + (p.spectator ? 'Oyna' : 'İzle') + '</button>' +
      '<button data-adm-kick="' + p.id + '" title="Lobiden at">At</button></span>';
  }
  var html = '';
  if (lobbyMode === 'teams') {
    for (var tIdx = 0; tIdx < C.TEAMS.length; tIdx++) {
      var team = C.TEAMS[tIdx];
      var members = players.filter(function (p) { return p.finalTeam === tIdx; });
      html += '<div class="teamcol"><div class="teamhead" style="color:' + team.color + '">' + team.name + ' (' + members.length + ')</div>' +
        members.map(function (p) { return chip(p, team.color); }).join('') + '</div>';
    }
    html = '<div class="teams">' + html + '</div>';
  } else {
    html = players.map(function (p, i) { return chip(p, C.PLAYER_COLORS[i] || '#888'); }).join('');
    for (var k = players.length; k < Math.max(minPlayers, Math.min(players.length + 1, C.MAX_PLAYERS)); k++) {
      html += '<div class="chip empty"><span class="avatar" style="background:#333"></span><span class="nm">Bekleniyor…</span></div>';
    }
  }
  if (specs.length) {
    html += amAdmin
      ? '<div class="specs">İzleyiciler</div>' + specs.map(function (p) { return chip(p, '#555'); }).join('')
      : '<div class="specs">İzleyiciler: ' + specs.map(function (p) { return escapeHtml(p.name); }).join(', ') + '</div>';
  }
  $('players').innerHTML = html;
  renderSettings(data.settings || C.defaultSettings(), amAdmin);
  $('modeHint').textContent = lobbyMode === 'teams'
    ? 'Kırmızı ve Yeşil takım, ortak kasa. Takımını seç ya da "Otomatik" bırak.'
    : 'Herkes kendi kasası için oynar.';
  if (characterPicker) {
    const taken = new Map(players.filter(p => p.id !== network.id).map(p => [p.character,p.name]));
    for (const button of characterPicker.children) {
      const character = Number(button.dataset.character);
      const reserved = taken.has(character);
      button.disabled = !me || me.spectator || reserved;
      button.classList.toggle('reserved',reserved);
      button.setAttribute('aria-pressed',String(me?.character === character));
      button.title = reserved ? taken.get(character) + ' seçti' : '';
      button.setAttribute('aria-label',characterNames[character] + (reserved ? ' (dolu)' : ''));
    }
  }
  if (data.blocker === 'teamCapacity') $('lobbyMsg').textContent = 'Takım başına en fazla 3 oyuncu.';
  else if (data.blocker === 'players') $('lobbyMsg').textContent = 'En az ' + minPlayers + ' oyuncu gerekli. Herkes hazır olunca başlar.';
  else if (data.blocker === 'teams') $('lobbyMsg').textContent = 'İki takımda da en az 1 oyuncu olmalı.';
});
// ---- round settings: admins edit them, everyone sees what's changed
function fmtSetting(d, v) {
  if (d.key === 'duration') return Math.floor(v / 60) + ':' + ('0' + (v % 60)).slice(-2);
  if (d.key === 'rotTime' && v === 0) return 'kapalı';
  if (d.key === 'spawnRate') return '×' + v;
  return String(v);
}
function renderSettings(settings, admin) {
  var box = $('settingsBox');
  if (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;  // don't fight a drag
  if (admin) {
    box.innerHTML = '<div class="section-title"><span>Oyun ayarları</span><button class="linkbtn" data-reset>Varsayılan</button></div>' +
      C.SETTINGS.map(function (d) {
        var v = settings[d.key];
        return '<label class="set"><span>' + d.label + '</span>' +
          '<input type="range" data-setting="' + d.key + '" min="' + d.min + '" max="' + d.max + '" step="' + d.step + '" value="' + v + '">' +
          '<b data-val="' + d.key + '">' + fmtSetting(d, v) + '</b></label>';
      }).join('');
  } else {
    var changed = C.SETTINGS.filter(function (d) { return settings[d.key] !== d.def; });
    box.innerHTML = changed.length
      ? '<div class="setsum">Ayarlar: ' + changed.map(function (d) { return d.label.replace(/ \(.*\)/, '') + ': <b>' + fmtSetting(d, settings[d.key]) + '</b>'; }).join(' · ') + '</div>'
      : '';
  }
}
$('settingsBox').addEventListener('input', function (e) {
  var key = e.target.getAttribute && e.target.getAttribute('data-setting');
  if (!key) return;
  var d = C.SETTINGS.filter(function (x) { return x.key === key; })[0];
  var label = $('settingsBox').querySelector('[data-val="' + key + '"]');
  if (label) label.textContent = fmtSetting(d, Number(e.target.value));
});
$('settingsBox').addEventListener('change', function (e) {
  var key = e.target.getAttribute && e.target.getAttribute('data-setting');
  if (!key) return;
  network.emit('admin:setting', { key: key, value: Number(e.target.value) });
  e.target.blur();
});
$('settingsBox').addEventListener('click', function (e) {
  if (e.target.hasAttribute && e.target.hasAttribute('data-reset')) network.emit('admin:setting', { key: '__reset__' });
});

// ---- invite: QR code + link of the address this page was opened from
function inviteUrl() {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}
function openInvite() {
  var url = inviteUrl();
  $('inviteUrl').textContent = url;
  try {
    var qr = qrcode(0, 'M');          // 0 = smallest size that fits
    qr.addData(url);
    qr.make();
    $('inviteQr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  } catch (e) {
    $('inviteQr').innerHTML = '';
  }
  var local = /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(location.hostname);
  $('inviteWarn').textContent = local ? 'Bu adres sadece bu bilgisayarda çalışır. Arkadaşların sunucunun adresini kullanmalı.' : '';
  $('inviteShare').classList.toggle('hidden', !navigator.share);
  $('inviteCopy').textContent = 'Kopyala';
  $('invite').classList.remove('hidden');
}
$('inviteBtn').addEventListener('click', openInvite);
$('inviteClose').addEventListener('click', function () { $('invite').classList.add('hidden'); });
$('invite').addEventListener('click', function (e) { if (e.target === this) this.classList.add('hidden'); });
$('inviteCopy').addEventListener('click', function () {
  var url = inviteUrl(), btn = this;
  var done = function () { btn.textContent = 'Kopyalandı'; };
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(url).then(done, fallback);
  } else {
    fallback();
  }
  // plain http (e.g. http://IP:port) has no clipboard API: select + execCommand instead
  function fallback() {
    var ta = document.createElement('textarea');
    ta.value = url;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    if (ok) return done();
    // couldn't copy: select the address so it can be copied by hand
    var range = document.createRange();
    range.selectNodeContents($('inviteUrl'));
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    btn.textContent = 'Adresi elle kopyala';
  }
});
$('inviteShare').addEventListener('click', function () {
  if (!navigator.share) return;
  navigator.share({ title: 'Mantar Kapışması', text: 'Mantar Kapışması oynayalım!', url: inviteUrl() }).catch(function () {});
});

network.on('lobby:countdown', function (d) {
  var el = $('countdown');
  if (d.seconds > 0) {
    window.gameSound?.play('tick');
    el.classList.remove('hidden');
    el.innerHTML = '<span>' + d.seconds + '</span>';
  } else {
    el.classList.add('hidden');
  }
});
$('players').addEventListener('click', function (e) {
  var b = e.target.closest('button');
  if (!b) return;
  if (b.hasAttribute('data-adm-kick')) {
    var name = b.closest('.chip').querySelector('.nm').textContent;
    if (confirm(name + ' lobiden atılsın mı?')) network.emit('admin:kick', { id: b.getAttribute('data-adm-kick') });
  } else if (b.hasAttribute('data-adm-spec')) {
    network.emit('admin:spectate', { id: b.getAttribute('data-adm-spec'), spectator: b.getAttribute('data-val') === 'true' });
  }
});
var kicked = false;
network.on('lobby:kicked', function () {
  kicked = true;
  $('lobbyMsg').textContent = 'Bir admin seni lobiden attı. Tekrar girmek için sayfayı yenile.';
  $('readyBtn').disabled = true;
  $('players').innerHTML = '';
});
network.on('lobby:full', function () { $('lobbyMsg').textContent = 'Lobi dolu (en fazla ' + C.MAX_PLAYERS + ' kişi).'; });

// ---------------------------------------------------------------- game events

function setState(s, reset) {
  if (!reset && state && state.roundId && s.roundId !== state.roundId) return;
  if (reset && !s.roundId) motion.reset();
  if (s.bushes) terrain = { bushes: s.bushes, muds: s.muds || [] };
  if (s.cfg) gameCfg = s.cfg;
  if (s.roundId && !motion.receive(s, network.id, performance.now(), reset)) return;
  if (reset) { combatReaction = {}; resetFeel(); renderPos = {}; interp = {}; trailClock = {}; lastCarrying = null; particles = []; floaters = []; hooks = []; bubbles = {}; decor = null; }
  var prev = state;
  var previousBush = state?.players[network.id]?.bush;
  state = s;
  var now = performance.now();
  for (var pid in s.players) {
    var sp = s.players[pid];
    var cur = renderPos[pid] || (renderPos[pid] = { x: sp.x, y: sp.y });
    interp[pid] = { fx: cur.x, fy: cur.y, tx: sp.x, ty: sp.y, t0: now };
  }
  if (!decor || decor.radius !== s.mapRadius) decor = buildDecor(s.mapRadius);
  var me = s.players[network.id];
  document.body.classList.toggle('ghost-view', Boolean(me?.effects?.ghost && mode !== 'spectating'));
  if (!reset && mode === 'playing' && me && previousBush !== undefined && previousBush !== me.bush) {
    addShake(4);
  }
  window.gameSound?.walking(Boolean(mode === 'playing' && me?.moving && !me.dashing && !me.stun));
  var carrying = me ? me.carrying : null;
  if (!reset && me && carrying !== lastCarrying) {
    if (!transferSound) window.gameSound?.play(carrying ? 'Al' : 'Bırak');
    transferSound = false;
    if (carrying) window.gameSound?.tones(effectTones[carrying]);
    else if (lastCarrying) window.gameSound?.tones([effectTones[lastCarrying][0] * 0.74]);
  }
  if (carrying && carrying !== lastCarrying) {
    var m = C.MUSHROOMS[carrying];
    toast('<span class="dot" style="background:' + m.color + '"></span>' + m.name + ' mantar: ' + m.desc);
    addShake(4);
    burst(me.x, me.y - C.PLAYER_RADIUS, m.color, 10, 160);
  }
  lastCarrying = carrying;
  // new leader gets a crown emote
  if (prev && !reset) {
    var a = leaderSide(prev), b = leaderSide(s);
    if (b !== null && b !== a) {
      var crate = s.crates[b];
      crate.members.forEach(function (id) { emote(id, '👑', 0.7); });
    }
  }
}

network.on('game:start', function (s) {
  window.gameSound?.tones([520,780]);
  clearTimeout(backTimer); clearTimeout(resultTimer);
  roundEnded = false;
  wasSpectator = !s.players[network.id];
  $('countdown').classList.add('hidden');
  setState(s, true);
  setMode(wasSpectator ? 'spectating' : 'playing');
  addShake(10);
  showBigText('BAŞLA!');
  buzz(50);
});
network.on('game:rejoin', function (s) {
  clearTimeout(backTimer); clearTimeout(resultTimer);
  roundEnded = false;
  wasSpectator = false;
  $('countdown').classList.add('hidden');
  setState(s, true);
  setMode('playing');
  toast('📶 Oyuna geri döndün!');
});
network.on('game:spectate', function (s) {
  clearTimeout(backTimer); clearTimeout(resultTimer);
  roundEnded = false;
  wasSpectator = true;
  setState(s, true);
  setMode('spectating');
});
network.on('game:state', function (s) {
  if (mode === 'playing' || mode === 'spectating') setState(s);
});

network.on('game:event', function (e) {
  const listener = state?.players?.[network.id];
  if (listener && Number.isFinite(e.x) && Number.isFinite(e.y)) {
    const strength = Math.max(0, 1 - Math.hypot(listener.x - e.x, listener.y - e.y) / 1000);
    if (strength > 0 && ['spawn','dash','hit'].includes(e.kind)) window.gameSound?.play(e.kind, strength * 0.55);
  }
  var me = network.id;
  var t = performance.now();
  feelEvent(e);
  if (e.by === me && ['steal','snatch','deposit'].includes(e.kind)) {
    transferSound = true;
    if (e.kind !== 'deposit') window.gameSound?.play('Çal');
    else if (e.count < (state?.winCount || C.WIN_COUNT)) window.gameSound?.play('Koy');
  }
  if ((e.kind === 'steal' && e.from === me) || (e.kind === 'snatch' && e.target === me)) {
    if (e.kind === 'snatch') transferSound = true;
    window.gameSound?.play('lost');
  }
  if (['hit', 'snatch', 'dashHit'].includes(e.kind)) {
    var dash = e.kind === 'dashHit';
    combatReaction[e.by] = { at: t, victim: false, dash: dash };
    combatReaction[e.target] = { at: t, victim: true, dash: dash };
    if (e.target === me) window.gameSound?.tones(dash ? [155, 84] : [220, 132]);
    else if (e.by === me) window.gameSound?.tones(dash ? [180, 315] : [310, 480]);
  }
  if (e.kind === 'hit') {
    flashUntil[e.target] = t + 140;
    burst(e.x, e.y, '#fde047', 12, 260);
    hooks.push({ from: e.by, to: e.target, fx: e.fx, fy: e.fy, life: 0.28 });
    floaters.push({ x: e.x, y: e.y - 50, text: e.hits + '/' + tackleHits(), life: 0.8, color: '#fde047' });
    if (e.target === me) addShake(11);
    else if (e.by === me) addShake(7);
  } else if (e.kind === 'snatch') {
    var tp = state && state.players[e.target];
    if (tp) { burst(tp.x, tp.y, '#fde047', 26, 380); flashUntil[e.target] = t + 220; }
    toast('🥊 ' + coloredName(e.name, e.slot) + ', ' + coloredName(e.targetName, e.targetSlot) + ' adlı oyuncunun mantarını kaptı!');
    emote(e.by, '😈', 0.5);
    emote(e.target, '😡', 0.5);
    if (e.target === me) addShake(20);
    else if (e.by === me) addShake(14);
  } else if (e.kind === 'steal') {
    toast('🫳 ' + coloredName(e.name, e.slot) + ', ' + sideName(e.fromSide, e.fromName) + ' kasasından çaldı!');
    emote(e.by, '🤭', 0.4);
    (e.members || []).forEach(function (id) { emote(id, '😱', 0.4); });
    if ((e.members || []).indexOf(me) >= 0) addShake(14);
    else if (e.by === me) addShake(7);
  } else if (e.kind === 'deposit') {
    var crate = state && state.crates[e.toSide];   // burst + "+1" play when the flying mushroom lands (feel.js)
    var win = state ? state.winCount : C.WIN_COUNT;
    if (e.own) {
      toast('📦 ' + coloredName(e.name, e.slot) + ' kasaya koydu (' + e.count + '/' + win + ')');
      emote(e.by, '😎', 0.25);
    } else {
      toast('🎁 ' + coloredName(e.name, e.slot) + ', ' + sideName(e.toSide, e.toName) + ' kasasına mantar koydu (' + e.count + '/' + win + ')');
      emote(e.by, '🎁', 0.6);
      if (crate) crate.members.forEach(function (id) { emote(id, '🤨', 0.4); });
    }
    if (e.by === me) addShake(6);
    else if (crate && crate.members.indexOf(me) >= 0) addShake(5);
  } else if (e.kind === 'dashHit') {
    burst(e.x, e.y, '#f8fafc', 22, 420);
    flashUntil[e.target] = t + 200;
    emote(e.by, '😤', 0.35);
    emote(e.target, '😵', 0.5);
    if (e.hits) floaters.push({ x: e.x, y: e.y - 50, text: e.hits + '/' + tackleHits(), life: 0.8, color: '#fde047' });
    if (e.defending) burst(e.x, e.y, '#fde047', 14, 300);
    if (e.target === me) addShake(e.defending ? 20 : 18);
    else if (e.by === me) addShake(12);
  } else if (e.kind === 'rush') {
    toast('Son 30 saniye · Sahada daha çok mantar var');
    addShake(8);
    if (state) Object.keys(state.players).forEach(function (id) { emote(id, '😮', 0.25); });
  } else if (e.kind === 'hot') {
    burst(0, 0, '#fde047', 14, 200);
  } else if (e.kind === 'rot') {
    burst(e.x, e.y, '#78716c', 12, 150);
    burst(e.x, e.y, C.MUSHROOMS[e.type].color, 6, 120);
  } else if (e.kind === 'away') {
    toast('📶 ' + coloredName(e.name, e.slot) + ' bağlantısı koptu, ' + e.seconds + ' sn içinde dönebilir');
  } else if (e.kind === 'back') {
    toast('📶 ' + coloredName(e.name, e.slot) + ' geri döndü');
  } else if (e.kind === 'left') {
    toast('👋 ' + coloredName(e.name, e.slot) + ' oyundan ayrıldı');
  }
});

var backTimer = null;
var resultTimer = null;
network.on('game:end', function (r) {
  roundEnded = true;
  motion.reset();
  var iWon = r.winnerIds && r.winnerIds.indexOf(network.id) >= 0;
  if (r.winnerIds?.length) window.gameSound?.play('victory', iWon ? 0.85 : 0.4);
  else window.gameSound?.tones(wasSpectator || !r.winnerIds?.length ? [440,440] : iWon ? [523,659,784] : [523,415,330]);
  // persistent profile: only rounds I actually played in
  var mine = (r.stats || []).filter(function (s) { return s.id === network.id; })[0];
  if (mine && mode === 'playing') {
    profile.games++;
    if (iWon) profile.wins++;
    profile.deposits += mine.deposits;
    profile.steals += mine.steals;
    profile.snatches += mine.snatches;
    profile.dashHits += mine.dashHits;
    profile.best = Math.max(profile.best, mine.deposits);
    saveProfile(profile);
    renderProfile();
    network.emit('profile:update', { profile: { games: profile.games, wins: profile.wins } });
  }
  var title;
  if (iWon) title = r.mode === 'teams' ? '🏆 Takımın kazandı!' : '🏆 Kazandın!';
  else if (r.winnerName) title = escapeHtml(r.winnerName) + (r.mode === 'teams' ? ' takımı kazandı!' : ' kazandı!');
  else title = 'Berabere';
  $('resultTitle').innerHTML = title;
  $('resultSub').textContent = r.reason === 'timeout' ? 'Süre doldu' : r.reason === 'abandoned' ? 'Rakipler oyundan ayrıldı' : '';
  $('scores').innerHTML = r.scores.map(function (s, i) {
    return '<li class="' + (i === 0 && r.winnerName ? 'first' : '') + '">' +
      '<span class="avatar" style="background:' + s.color + '">' + escapeHtml((s.name || '?').charAt(0).toUpperCase()) + '</span>' +
      escapeHtml(s.name) + (s.members.indexOf(network.id) >= 0 && r.mode !== 'teams' ? ' (sen)' : '') +
      '<span class="cnt">' + s.count + '</span></li>';
  }).join('');
  $('awards').innerHTML = (r.awards || []).map(function (a) {
    return '<div class="award"><span class="em">' + a.emoji + '</span><div><b>' + a.title + '</b>' +
      '<span>' + escapeHtml(a.name) + ' · ' + a.value + awardUnit(a.key) + '</span></div></div>';
  }).join('');
  var rows = (r.stats || []).slice().sort(function (a, b) { return (b.deposits + b.gifts) - (a.deposits + a.gifts); });
  $('statsTable').innerHTML = '<tr><th></th><th title="Kasaya koyduğu">📦</th><th title="Kasadan çaldığı">🫳</th><th title="Vurup kaptığı">🥊</th>' +
    '<th title="Dash ile sersemlettiği">💥</th><th title="Mantarı kapılan">😵</th><th title="Yürüdüğü mesafe (m)">👟</th></tr>' +
    rows.map(function (s) {
      var color = r.mode === 'teams' ? C.TEAMS[s.side].color : C.PLAYER_COLORS[s.slot];
      return '<tr' + (s.id === network.id ? ' class="me"' : '') + '><td><span class="dot" style="background:' + color + '"></span>' + escapeHtml(s.name) + '</td>' +
        '<td>' + s.deposits + '</td><td>' + s.steals + '</td><td>' + s.snatches + '</td><td>' + s.dashHits + '</td><td>' + s.snatched + '</td><td>' + s.distance + '</td></tr>';
    }).join('');
  (r.winnerIds || []).forEach(function (id) { emote(id, '🏆', 1, true); });
  addShake(iWon ? 18 : 10);
  // a win gets a slow-motion zoom on the winning crate first (feel.js)
  var moment = r.reason === 'win' && startWinMoment(r);
  if (mode === 'playing') buzz(iWon ? [60, 60, 60, 60, 200] : 150);
  clearTimeout(resultTimer);
  resultTimer = setTimeout(function () { setMode('result'); }, moment ? 2600 : 900);
  clearTimeout(backTimer);
  backTimer = setTimeout(backToLobby, 20000);
});

function awardUnit(key) {
  return key === 'distance' ? ' m' : key === 'steals' ? ' çalma' : key === 'snatches' ? ' kapma'
    : key === 'dashHits' ? ' çarpma' : key === 'gifts' ? ' hediye' : key === 'snatched' ? ' kez kapıldı' : '';
}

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
  if (mode !== 'playing' || roundEnded || !network.socket.connected) return;
  sendMovement(true);
  network.emit('action', motion.roundId ? { roundId: motion.roundId, inputSeq: motion.seq } : undefined);
  actionBtn.pressedUntil = performance.now() + 150;
}

function doDash() {
  if (mode !== 'playing' || roundEnded || !network.socket.connected) return;
  sendMovement(true);
  network.emit('dash', motion.roundId ? { roundId: motion.roundId } : undefined);
  dashBtn.pressedUntil = performance.now() + 150;
}

addEventListener('keydown', function (e) {
  if (e.target && e.target.tagName === 'INPUT') return;
  var k = e.key.toLowerCase();
  var changed = !keys[k];
  if (changed) captureMovement();
  keys[k] = true;
  if (changed && /^(w|a|s|d|arrowup|arrowdown|arrowleft|arrowright)$/.test(k)) sendMovement(true);
  if (mode === 'playing' && (k === ' ' || k.indexOf('arrow') === 0)) e.preventDefault();
  if ((k === ' ' || k === 'e') && !e.repeat) doAction();
  if ((k === 'shift' || k === 'q') && !e.repeat) doDash();
});
addEventListener('keyup', function (e) { captureMovement(); keys[e.key.toLowerCase()] = false; sendMovement(true); });
addEventListener('blur', function () { captureMovement(); keys = {}; joy.id = null; lookPointer = null; sendMovement(true); });

canvas.addEventListener('pointerdown', function (e) {
  if (mode !== 'playing') return;
  if (Math.hypot(e.clientX - actionBtn.x, e.clientY - actionBtn.y) <= actionBtn.r * 1.2) { doAction(); return; }
  if (Math.hypot(e.clientX - dashBtn.x, e.clientY - dashBtn.y) <= dashBtn.r * 1.25) { doDash(); return; }
  if (window.rotateArenaCamera && lookPointer === null && e.clientX >= view.w / 2) {
    canvas.setPointerCapture(e.pointerId);
    lookPointer = { id: e.pointerId, x: e.clientX };
    return;
  }
  // Joystick: only starts in the bottom-left quarter of the screen, and its
  // base stays where it first appeared (kept fully on screen).
  if (joy.id === null && e.clientX < view.w / 2 && e.clientY > view.h / 2) {
    if (e.pointerType === 'mouse' && window.renderArena) return;
    canvas.setPointerCapture(e.pointerId);
    joy.id = e.pointerId;

    joy.bx = Math.max(joy.max + 8, Math.min(view.w / 2 - joy.max * 0.5, e.clientX));
    joy.by = Math.max(view.h / 2, Math.min(view.h - joy.max - 8, e.clientY));
    joy.originX = e.clientX;
    joy.originY = e.clientY;
    joy.x = joy.bx;
    joy.y = joy.by;
  }
});
canvas.addEventListener('pointermove', function (e) {
  if (e.pointerId === lookPointer?.id) {
    window.rotateArenaCamera(e.clientX - lookPointer.x);
    lookPointer.x = e.clientX;
    return;
  }
  if (e.pointerId !== joy.id) return;
  var wasMoving = currentInput().moving;
  captureMovement();
  // the base never moves; the knob is clamped to the base radius
  var dx = e.clientX - joy.originX, dy = e.clientY - joy.originY;
  var d = Math.hypot(dx, dy);
  var k = d > joy.max ? joy.max / d : 1;
  joy.x = joy.bx + dx * k;
  joy.y = joy.by + dy * k;
  if (wasMoving !== currentInput().moving) sendMovement(true);
});
function endPointer(e) { if (e.pointerId === lookPointer?.id) lookPointer = null; if (e.pointerId === joy.id) { captureMovement(); joy.id = null; sendMovement(true); } }
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('lostpointercapture', endPointer);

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
  var angle = Math.atan2(dy, dx) - (window.arenaCameraYaw?.() ?? 0);
  return { angle: Math.atan2(Math.sin(angle), Math.cos(angle)), moving: dx !== 0 || dy !== 0 };
}

var lookPointer = null;
var lastSent = '';
function captureMovement() {
  if (mode === 'playing' && !roundEnded && motion.roundId && network.socket.connected) {
    motion.advance(performance.now(), currentInput());
  }
}
function sendMovement(force) {
  if (mode !== 'playing' || roundEnded || !state || !state.players[network.id] || !network.socket.connected) {
    lastSent = ''; return;
  }
  var inp = currentInput();
  if (motion.roundId) {
    motion.advance(performance.now(), inp);
    var commands = motion.takeCommands();
    if (commands.length || force) network.emit('input', { roundId: motion.roundId, commands: commands, intent: inp });
    return;
  }
  var sig = inp.moving ? inp.angle.toFixed(2) : 'stop';
  if (sig !== lastSent) { network.emit('input', inp); lastSent = sig; }
}
setInterval(function () { sendMovement(false); }, 1000 / C.TICK_RATE);

// ---------------------------------------------------------------- game helpers

function playerColor(p) {
  return state && state.mode === 'teams' ? C.TEAMS[p.side].color : C.PLAYER_COLORS[p.slot];
}

function sideName(side, name) {
  var c = state && state.crates[side];
  return '<b style="color:' + (c ? c.color : '#fff') + '">' + escapeHtml(name) + '</b>';
}

function crateAt(p) {
  for (var i = 0; i < state.crates.length; i++) {
    if (dist(p, state.crates[i]) <= C.CRATE_RADIUS) return state.crates[i];
  }
  return null;
}

// Side with the most mushrooms (unique and > 0), or null.
function leaderSide(s) {
  var best = null, bestN = 0, tie = false;
  for (var i = 0; i < s.crates.length; i++) {
    var n = s.crates[i].mushrooms.length;
    if (n > bestN) { best = i; bestN = n; tie = false; } else if (n === bestN && n > 0) tie = true;
  }
  return tie ? null : best;
}

function playerView(id) {
  return motion.renderPlayers[id] || state.players[id];
}

// Use the same visibility rule for a player's body and their visual trails.
function playerFxVisible(id) {
  if (!state || !state.players[id]) return false;
  var p = playerView(id), pos = renderPos[id] || p;
  var me = mode === 'playing' ? state.players[network.id] : null;
  var myPos = renderPos[network.id] || me;
  if (me && id !== network.id && me.side !== p.side && p.bush && dist(myPos, pos) > C.BUSH_REVEAL) return false;
  if (me && me.effects.blind && id !== network.id && !canSee(myPos, pos.x, pos.y)) return false;
  return !p.effects.ghost || id === network.id || !!(me && me.side === p.side);
}

// Enemies hiding in a bush are invisible unless close.
function isHidden(me, id, o) {
  if (!me || id === network.id || me.side === o.side) return false;
  if (o.bush && dist(me, o) > C.BUSH_REVEAL) return true;
  return false;
}

// Mirrors server/game.js handleAction so the button can show what will happen.
function actionHint(me) {
  if (!me || !state || me.stun > 0) return null;
  if (me.carrying) {
    var c = crateAt(me);
    if (!c) return 'Bırak';
    return c.side === me.side ? 'Koy' : 'Ona koy';
  }
  for (var i = 0; i < state.mushrooms.length; i++) {
    if (dist(me, state.mushrooms[i]) <= C.PLAYER_RADIUS + C.PICKUP_RANGE) return 'Al';
  }
  var bestId = null, bestD = C.TACKLE_RANGE;
  for (var id in state.players) {
    var o = state.players[id];
    if (id === network.id || !o.carrying || o.side === me.side) continue;
    var d = dist(me, o);
    if (d <= bestD) { bestD = d; bestId = id; }
  }
  if (bestId) {
    var hits = me.tackle && me.tackle.target === bestId ? me.tackle.hits : 0;
    return 'Vur ' + (hits + 1) + '/' + tackleHits();
  }
  var cr = crateAt(me);
  if (cr && cr.side !== me.side && cr.mushrooms.length) return cr.defended ? 'Korunuyor' : 'Çal';
  return null;
}

// ---------------------------------------------------------------- juice

function addShake(m) { shake.mag = Math.min(12, Math.max(shake.mag, m * 0.55)); }

// Automatic emotes are deliberately rare: each call only fires with `chance`
// and a player shows at most one bubble per EMOTE_COOLDOWN ms (force skips both).
var EMOTE_COOLDOWN = 5000;
var lastEmoteAt = {};
function emote(id, emoji, chance, force) {
  var now = performance.now();
  if (!force) {
    if (Math.random() > (chance === undefined ? 1 : chance)) return;
    if (lastEmoteAt[id] && now - lastEmoteAt[id] < EMOTE_COOLDOWN) return;
  }
  lastEmoteAt[id] = now;
  bubbles[id] = { emoji: emoji, until: now + 1700 };
}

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
  ctx.clearRect(0, 0, view.w, view.h);
  if (!window.renderArena) {
    ctx.fillStyle = '#0a0f09';
    ctx.fillRect(0, 0, view.w, view.h);
  }
  if (!state) { window.renderArena?.(null); return; }

  if (motion.roundId) renderPos = motion.positions(t, network.id,
    mode === 'playing' && !roundEnded ? currentInput() : { angle: 0, moving: false });
  // Linear interpolation from where we drew the player to the newest server
  // position over one tick: constant speed between 20 Hz snapshots (also during
  // a dash), instead of an exponential chase that snapped in steps.
  for (var id in state.players) {
    var p = playerView(id);
    var r = renderPos[id] || (renderPos[id] = { x: p.x, y: p.y });
    var it = interp[id];
    if (!motion.roundId && it) {
      var a = Math.min(1, (t - it.t0) / C.TICK_INTERVAL);
      r.x = it.fx + (it.tx - it.fx) * a;
      r.y = it.fy + (it.ty - it.fy) * a;
    }
    if (p.dashing && playerFxVisible(id)) {
      trailClock[id] = (trailClock[id] || 0) + dt;
      if (trailClock[id] >= 0.03) {           // fixed rate, independent of refresh rate
        trailClock[id] = 0;
        particles.push({ owner: id, x: r.x, y: r.y, vx: 0, vy: 0, life: 0.25, max: 0.25, color: hexA(playerColor(p), 0.6), size: C.PLAYER_RADIUS * 0.8 });
      }
    }
  }
  if (particles.length > MAX_PARTICLES) particles.splice(0, particles.length - MAX_PARTICLES);
  updateJuice(dt * slowmo);
  updateFeel(t, dt * slowmo);
  frameDt = dt;

  var me = state.players[network.id];
  var myPos = me ? renderPos[network.id] : null;
  var playing = mode === 'playing' && me;

  // camera: follow me (with lead / punch / rush zoom, feel.js); after a win
  // glide to the winning crate; spectators see the whole map
  var camRot = 0;
  if (winFocus) {
    winCamera(dt);
  } else if (playing || (mode === 'result' && myPos)) {
    var fc = feelCamera(me, myPos, t, dt);
    cam.scale = fc.scale;
    cam.x = fc.x;
    cam.y = fc.y;
    camRot = fc.rot;
  } else {
    cam.scale = Math.min(view.w, view.h) / (state.mapRadius * 2.1);
    cam.x = 0;
    cam.y = 0;
  }
  // Smooth shake: a few summed sines instead of a new random offset every
  // frame (which looked like tearing on 60–120 Hz screens).
  var sx = shake.mag * (Math.sin(t * 0.061) * 0.6 + Math.sin(t * 0.137 + 1.3) * 0.4);
  var sy = shake.mag * (Math.sin(t * 0.053 + 2.1) * 0.6 + Math.sin(t * 0.119 + 0.4) * 0.4);

  // Only the Kör (blind) mushroom limits sight; otherwise the follow camera
  // itself is what limits how much of the big map you see.
  var blind = !!(playing && me.effects.blind);
  var viewer = playing ? Object.assign({}, me, myPos) : null;

  var hint = playing ? actionHint(me) : null;
  if (window.renderArena) {
    window.renderArena(state, me, renderPos, dt, t / 1000, mode, sx, sy);
    drawArenaFeedback(t, blind ? myPos : null);
    if (hint && !isTouch) drawLabel('E / Boşluk · ' + hint, view.w / 2, view.h - 58);
  } else {

    ctx.save();
    ctx.translate(view.w / 2 + sx, view.h / 2 + sy);
    if (camRot) ctx.rotate(camRot);
    ctx.scale(cam.scale, cam.scale);
    ctx.translate(-cam.x, -cam.y);

    drawMap(t);
    drawDecals();
    drawCrates(t);
    drawGroundMushrooms(t, blind ? myPos : null);
    drawHooks();
    drawAfterimages();
    drawPlayers(t, blind ? myPos : null, viewer);
    drawFlyers(t);
    drawBushes(viewer);
    drawParticles();
    drawBubbles(t, viewer);
    hint = playing ? actionHint(viewer) : null;
    if (hint && !isTouch) drawWorldHint(hint, me);
    ctx.restore();

    if (blind) drawFog(view.w / 2 + sx, view.h / 2 + sy, C.BLIND_RADIUS * cam.scale);
  }
  drawScreenFx(me, t, !!playing);
  var impact = playing && combatReaction[network.id];
  if (impact?.victim && t - impact.at < 260) {
    var edge = ctx.createRadialGradient(view.w / 2, view.h / 2, view.h * 0.28,
      view.w / 2, view.h / 2, Math.hypot(view.w, view.h) * 0.5);
    edge.addColorStop(0, 'transparent');
    edge.addColorStop(1, 'rgba(190,42,23,' + (0.45 * (1 - (t - impact.at) / 260)) + ')');
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, view.w, view.h);
  }
  if (playing) {
    drawCrateArrow(me, myPos);
    drawLeaderArrow(me, myPos);
  }
  drawTimer();
  drawScoreboard(me);
  if (me) drawEffects(me);
  if (playing && me.bush) drawLabel('Çalıdasın', view.w / 2, view.h - 44);
  if (playing && me.stun > 0) drawCenterLabel('😵 Sersemledin!');
  if (playing && motion.roundId && motion.isStale(t)) drawLabel('Bağlantı bekleniyor…', view.w / 2, view.h - 45);
  if (mode === 'spectating') drawLabel('İzleyici modu', view.w / 2, view.h - 20);
  if (mode === 'playing') drawControls(hint, t, me);
}
requestAnimationFrame(frame);

function drawArenaFeedback(t, blindFrom) {
  function point(x, y, height) {
    if (blindFrom && !canSee(blindFrom, x, y, C.BLIND_RADIUS)) return null;
    return window.projectArena(x, y, height);
  }
  for (var id in state.players) {
    var p = state.players[id], pos = renderPos[id];
    var viewer = mode === 'playing' ? state.players[network.id] : null;
    if (isHidden(viewer, id, { ...p, x: pos.x, y: pos.y })) continue;
    if (id !== network.id && p.effects.ghost && (!viewer || viewer.side !== p.side)) continue;
    var label = point(pos.x, pos.y, 3.3);
    if (!label) continue;
    var hits = Object.values(state.players).reduce(function (max, player) {
      return player.tackle?.target === id ? Math.max(max, player.tackle.hits) : max;
    }, 0);
    outlinedText(p.name, label.x, label.y, 13, '#fff');
    if (bubbles[id]?.until > t) outlinedText(bubbles[id].emoji, label.x + 21, label.y - 14, 23, '#fff');
    else if (bubbles[id]) delete bubbles[id];
    if (hits) outlinedText('●'.repeat(hits) + '○'.repeat(tackleHits() - hits), label.x, label.y - 16, 13, '#fde047');
    if (flashUntil[id] > t) outlinedText('✦', label.x, label.y + 25, 25, '#fde047');
  }
  state.crates.forEach(function (crate) {
    var label = point(crate.x, crate.y, 1.75);
    if (label) outlinedText((crate.defended ? '🛡️ ' : '') + crate.name + ' ' + crate.mushrooms.length + '/' + state.winCount, label.x, label.y, 13, crate.color);
  });
  hooks.forEach(function (hook) {
    var from = renderPos[hook.from] || {x: hook.fx, y: hook.fy}, to = renderPos[hook.to];
    if (!to) return;
    var a = point(from.x, from.y, 1.1), b = point(to.x, to.y, 1.1);
    if (!a || !b) return;
    ctx.globalAlpha = Math.min(1, hook.life * 5);
    ctx.strokeStyle = '#fff1cf';
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 4]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);
  });
  ctx.globalAlpha = 1;
  particles.forEach(function (q) {
    var label = point(q.x, q.y, 0.8);
    if (!label) return;
    ctx.globalAlpha = Math.max(0, q.life / q.max);
    ctx.fillStyle = q.color;
    ctx.beginPath();
    ctx.arc(label.x, label.y, q.size * 0.48, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = 1;
  floaters.forEach(function (q) {
    var label = point(q.x, q.y, 3.7);
    if (label) outlinedText(q.text, label.x, label.y, 16, q.color);
  });
}

function updateJuice(dt) {
  shake.mag *= Math.exp(-dt * 9);
  if (shake.mag < 0.3) shake.mag = 0;
  for (var i = particles.length - 1; i >= 0; i--) {
    var q = particles[i];
    q.life -= dt;
    if (q.life <= 0) { particles.splice(i, 1); continue; }
    q.x += q.vx * dt; q.y += q.vy * dt;
    if (q.gravity) { q.vy += q.gravity * dt; q.vx *= 0.98; }
    else { q.vx *= 0.9; q.vy *= 0.9; }
  }
  for (var j = floaters.length - 1; j >= 0; j--) {
    floaters[j].life -= dt;
    floaters[j].y -= 60 * dt;
    if (floaters[j].life <= 0) floaters.splice(j, 1);
  }
  for (var h = hooks.length - 1; h >= 0; h--) {
    hooks[h].life -= dt;
    if (hooks[h].life <= 0) hooks.splice(h, 1);
  }
}

function inView(x, y, pad) {
  var hw = view.w / 2 / cam.scale + pad, hh = view.h / 2 / cam.scale + pad;
  return Math.abs(x - cam.x) < hw && Math.abs(y - cam.y) < hh;
}

function drawMap(t) {
  var R = state.mapRadius;
  ctx.fillStyle = '#1f2e12';
  ctx.beginPath(); ctx.arc(0, 0, R + 40, 0, Math.PI * 2); ctx.fill();
  // ground: the grass texture tiled across the map (pattern in world units),
  // with a soft darkening toward the edge; plain gradient until it loads
  if (!grassPattern && artReady(ART.grass)) {
    grassPattern = ctx.createPattern(ART.grass, 'repeat');
    if (grassPattern && grassPattern.setTransform && typeof DOMMatrix !== 'undefined') {
      grassPattern.setTransform(new DOMMatrix().scale(GRASS_TILE / ART.grass.naturalWidth));
    }
  }
  if (grassPattern) {
    ctx.fillStyle = grassPattern;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
    var vg = ctx.createRadialGradient(0, 0, R * 0.55, 0, 0, R);
    vg.addColorStop(0, 'rgba(10,20,5,0)');
    vg.addColorStop(1, 'rgba(10,20,5,0.35)');
    ctx.fillStyle = vg;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
  } else {
    var g = ctx.createRadialGradient(0, 0, R * 0.1, 0, 0, R);
    g.addColorStop(0, '#5b8f1c');
    g.addColorStop(1, '#3f6b12');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
  }

  // mud
  for (var m = 0; m < terrain.muds.length; m++) {
    var mud = terrain.muds[m];
    if (!inView(mud.x, mud.y, mud.r)) continue;
    ctx.fillStyle = '#5b3a1a';
    ctx.beginPath(); ctx.ellipse(mud.x, mud.y, mud.r, mud.r * 0.86, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#6f4824';
    ctx.beginPath(); ctx.ellipse(mud.x - mud.r * 0.15, mud.y - mud.r * 0.1, mud.r * 0.7, mud.r * 0.55, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (var b = 0; b < 4; b++) {
      var ba = b * 1.7 + mud.x * 0.01;
      ctx.beginPath(); ctx.arc(mud.x + Math.cos(ba) * mud.r * 0.45, mud.y + Math.sin(ba) * mud.r * 0.4, 8 + b * 2, 0, Math.PI * 2); ctx.fill();
    }
  }

  // decor
  var items = decor.items;
  for (var i = 0; i < items.length; i++) {
    var d = items[i];
    if (!inView(d.x, d.y, 30)) continue;
    if (d.kind === 'grass') {
      if (grassPattern) continue;          // the grass texture replaces the drawn tufts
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

  // central hotspot with countdown to its next mushroom
  if (inView(0, 0, C.HOT_RADIUS + 60)) {
    ctx.fillStyle = state.rush ? 'rgba(250, 204, 21, 0.22)' : 'rgba(250, 204, 21, 0.12)';
    ctx.beginPath(); ctx.arc(0, 0, C.HOT_RADIUS, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.75)';
    ctx.lineWidth = 6;
    ctx.setLineDash([22, 14]);
    ctx.lineDashOffset = -t / 40;
    ctx.beginPath(); ctx.arc(0, 0, C.HOT_RADIUS, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    var capFull = state.mushroomCap && state.mushroomTotal >= state.mushroomCap;
  }

  ctx.strokeStyle = '#2b4a0e';
  ctx.lineWidth = 14;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
}

function drawBushes(viewer) {
  var inMine = viewer && viewer.bush;
  for (var i = 0; i < terrain.bushes.length; i++) {
    var b = terrain.bushes[i];
    if (!inView(b.x, b.y, b.r + 20)) continue;
    // the bush you're standing in turns see-through for you
    var mine = inMine && dist(viewer, b) < b.r;
    ctx.globalAlpha = mine ? 0.45 : 1;
    var art = ART.bushes[i % ART.bushes.length];
    if (artReady(art)) {
      var bw = b.r * 2.5, bh = bw * art.naturalHeight / art.naturalWidth;
      ctx.drawImage(art, b.x - bw / 2, b.y + b.r * 0.85 - bh, bw, bh);
      ctx.globalAlpha = 1;
      continue;
    }
    var blobs = [[0, 0, 1], [-0.45, 0.15, 0.62], [0.45, 0.1, 0.65], [0.05, -0.4, 0.6], [-0.2, 0.45, 0.55], [0.3, 0.45, 0.5]];
    ctx.fillStyle = '#14532d';
    for (var j = 0; j < blobs.length; j++) {
      ctx.beginPath(); ctx.arc(b.x + blobs[j][0] * b.r, b.y + blobs[j][1] * b.r, blobs[j][2] * b.r * 0.75, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#166534';
    for (var q = 0; q < blobs.length; q++) {
      ctx.beginPath(); ctx.arc(b.x + blobs[q][0] * b.r - 6, b.y + blobs[q][1] * b.r - 8, blobs[q][2] * b.r * 0.55, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#4ade80';
    for (var l = 0; l < 5; l++) {
      ctx.beginPath(); ctx.arc(b.x + Math.cos(l * 2.1) * b.r * 0.5, b.y + Math.sin(l * 2.1) * b.r * 0.45, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

function drawCrates(t) {
  var lead = leaderSide(state);
  for (var i = 0; i < state.crates.length; i++) {
    var c = state.crates[i];
    if (!inView(c.x, c.y, 150)) continue;
    var active = c.members.some(function (id) { return !!state.players[id]; });
    var mine = c.members.indexOf(network.id) >= 0;

    ctx.globalAlpha = active ? 1 : 0.5;
    ctx.fillStyle = hexA(c.color, 0.18);
    ctx.strokeStyle = c.color;
    ctx.lineWidth = mine ? 6 : 4;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.arc(c.x, c.y, C.CRATE_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    drawLeaderGlow(c, t);

    // box + stored mushrooms squash when a mushroom lands in / leaves the crate
    var bs = crateScale(c.side, t);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(bs, 2 - bs);
    ctx.translate(-c.x, -c.y);

    // stored mushrooms (top of the stack is stolen first): an arc of icons for
    // small win counts, a segmented bar for big team crates so it stays readable
    var win = state.winCount;
    if (win <= 7) {
      for (var j = 0; j < win; j++) {
        var a = Math.PI + (j / Math.max(1, win - 1)) * Math.PI;
        var mx = c.x + Math.cos(a) * 54, my = c.y + Math.sin(a) * 43 + 18;
        if (j < c.mushrooms.length) drawShroom(c.mushrooms[j], mx, my, win > 5 ? 26 : 30);
        else {
          ctx.fillStyle = 'rgba(0,0,0,0.25)';
          ctx.beginPath(); ctx.arc(mx, my - 4, 6, 0, Math.PI * 2); ctx.fill();
        }
      }
    } else {
      var bw = 120, bh = 14, gap = 2, bx = c.x - bw / 2, by = c.y - 58;
      var segW = (bw - gap * (win - 1)) / win;
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      roundRect(bx - 4, by - 4, bw + 8, bh + 8, 6);
      ctx.fill();
      for (var q = 0; q < win; q++) {
        ctx.fillStyle = q < c.mushrooms.length ? C.MUSHROOMS[c.mushrooms[q]].color : 'rgba(255,255,255,0.12)';
        ctx.fillRect(bx + q * (segW + gap), by, segW, bh);
      }
    }

    // defended shield
    var iconY = win <= 7 ? c.y - 30 : c.y - 82;
    
    

    ctx.restore();

    var label = c.name + (mine && state.mode !== 'teams' ? ' (sen)' : '') + '  ' + c.mushrooms.length + '/' + win;
    outlinedText(label, c.x, c.y + C.CRATE_RADIUS + 26, worldFont(12, 20), '#fff');
    ctx.globalAlpha = 1;
  }
}

function canSee(from, x, y) {
  return !from || Math.hypot(x - from.x, y - from.y) <= C.BLIND_RADIUS + 40;
}

function drawGroundMushrooms(t, from) {
  for (var i = 0; i < state.mushrooms.length; i++) {
    var m = state.mushrooms[i];
    if (!canSee(from, m.x, m.y) || !inView(m.x, m.y, 40)) continue;
    var bob = Math.sin(t / 300 + m.id) * 3;
    // about to rot: shrink and blink faster and faster
    var size = 56, alpha = 1;
    if (m.rot !== null && m.rot !== undefined && m.rot < 5000) {
      var u = m.rot / 5000;
      size = 56 * (0.65 + 0.35 * u);
      alpha = 0.45 + 0.55 * Math.abs(Math.sin(t / (m.rot < 2000 ? 70 : 150)));
      bob = 0;
    }
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(m.x, m.y + size * 0.4, 22 * size / 56, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    drawShroom(m.type, m.x, m.y + bob, size, alpha);
  }
}

// Hook line from hitter to the carrier being yanked.
function drawHooks() {
  for (var i = 0; i < hooks.length; i++) {
    var h = hooks[i];
    var a = renderPos[h.from] || { x: h.fx, y: h.fy };
    var b = renderPos[h.to];
    if (!b || !playerFxVisible(h.from) || !playerFxVisible(h.to)) continue;
    ctx.globalAlpha = Math.min(1, h.life * 5);
    ctx.strokeStyle = '#e7e5e4';
    ctx.lineWidth = 4;
    ctx.setLineDash([10, 6]);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    // hook head
    var ang = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(ang);
    ctx.strokeStyle = '#fafaf9';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(-6, 0, 12, -Math.PI * 0.6, Math.PI * 0.6);
    ctx.stroke();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

var playerHeadAtlas = new Image();
playerHeadAtlas.src = 'assets/player-heads.webp?v=1';

function drawPlayerHead(p, radius) {
  if (!playerHeadAtlas.complete || !playerHeadAtlas.naturalWidth) return false;
  var character = Number.isInteger(p.character) ? p.character : p.slot;
  var row = Math.max(0, Math.min(5, character || 0));
  var column = state.mode === 'teams' ? 6 + (p.side === 1 ? 1 : 0) : Math.max(0, Math.min(5, p.slot || 0));
  ctx.save();
  ctx.beginPath();
  ctx.arc(0,0,radius-2,0,Math.PI*2);
  ctx.clip();
  ctx.drawImage(playerHeadAtlas,column*128,row*128,128,128,-radius,-radius,radius*2,radius*2);
  ctx.restore();
  return true;
}

function drawPlayers(t, from, viewer) {
  var hitsOn = {};
  for (var hid in state.players) {
    var tk = playerView(hid).tackle;
    if (tk) hitsOn[tk.target] = Math.max(hitsOn[tk.target] || 0, tk.hits);
  }
  var lead = leaderSide(state);

  var ids = Object.keys(state.players).sort(function (a, b) { return renderPos[a].y - renderPos[b].y; });
  for (var i = 0; i < ids.length; i++) {
    var id = ids[i];
    var p = playerView(id);
    var pos = renderPos[id];
    var isMe = id === network.id;
    if (!isMe && !canSee(from, pos.x, pos.y)) continue;
    if (!inView(pos.x, pos.y, 80)) continue;
    if (isHidden(viewer, id, { side: p.side, bush: p.bush, x: pos.x, y: pos.y })) continue;
    var ghost = !!p.effects.ghost;
    var color = playerColor(p);
    var R = C.PLAYER_RADIUS;

    if (ghost && !isMe && (!viewer || viewer.side !== p.side)) {
      // invisible — only the carried mushroom floats around
      if (p.carrying && !flyingTo[id]) drawShroom(p.carrying, pos.x, pos.y - R - 8, 38, 0.85);
      continue;
    }

    // ghost: I see myself as a shimmering see-through figure
    ctx.globalAlpha = ghost ? 0.3 + 0.18 * Math.sin(t / 90) : p.away ? 0.4 : 1;

    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + R * 0.85, R * 0.9, R * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();

    // effect ring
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
    ctx.lineDashOffset = 0;

    // body (squashes + flashes white when hit, stretches while dashing)
    var flashing = flashUntil[id] && t < flashUntil[id];
    var stunned = p.stun > 0;
    var wob = p.effects.dizzy ? Math.sin(t / 120) * 0.25 : stunned ? Math.sin(t / 70) * 0.18 : 0;
    ctx.save();
    ctx.translate(pos.x, pos.y);
    if (p.dashing) { ctx.rotate(p.angle); ctx.scale(1.35, 0.78); ctx.rotate(-p.angle); }
    ctx.rotate(wob);
    if (flashing) ctx.scale(1.18, 0.85);
    ctx.fillStyle = flashing ? '#fff' : color;
    ctx.strokeStyle = isMe ? '#fff' : 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (!drawPlayerHead(p,R)) {
    var look = p.moving ? p.angle : Math.PI / 2;
    var lx = Math.cos(look) * 4, ly = Math.sin(look) * 4;
    for (var s = -1; s <= 1; s += 2) {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(s * 8, -4, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111';
      if (flashing || stunned) {
        ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('x', s * 8, 0);
      } else {
        ctx.beginPath(); ctx.arc(s * 8 + lx * 0.6, -4 + ly * 0.6, 3, 0, Math.PI * 2); ctx.fill();
      }
    }
    }
    ctx.restore();

    // stun stars
    if (stunned) {
      for (var st = 0; st < 3; st++) {
        var sa = t / 220 + st * 2.1;
        drawStar(pos.x + Math.cos(sa) * 22, pos.y - R - 12 + Math.sin(sa) * 6, 7);
      }
    }

    if (p.carrying && !flyingTo[id]) {
      // the carried mushroom stays fully visible even while my body shimmers as a ghost
      var bodyAlpha = ctx.globalAlpha;
      ctx.globalAlpha = p.away ? 0.4 : 1;
      drawShroom(p.carrying, pos.x, pos.y - R - 8, 38);
      ctx.globalAlpha = bodyAlpha;
    }

    // tackle progress pips over the victim
    if (hitsOn[id]) {
      for (var h = 0; h < tackleHits(); h++) {
        ctx.fillStyle = h < hitsOn[id] ? '#fde047' : 'rgba(0,0,0,0.45)';
        ctx.beginPath();
        ctx.arc(pos.x + (h - (tackleHits() - 1) / 2) * 16, pos.y + R + 16, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    var ny = pos.y - R - (p.carrying ? 46 : 12);
    var crown = lead !== null && state.crates[lead].members.indexOf(id) >= 0 ? '👑' : '';
    outlinedText(p.name, pos.x, ny, worldFont(11, 16), state.mode === 'teams' ? color : '#fff', p.away ? '📶' : crown);
    ctx.globalAlpha = 1;
  }
}

// Automatic emotes: a speech bubble with an emoji above the player.
function drawBubbles(t, viewer) {
  for (var id in bubbles) {
    var b = bubbles[id];
    if (t > b.until) { delete bubbles[id]; continue; }
    var p = playerView(id), pos = renderPos[id];
    if (!p || !pos) continue;
    if (isHidden(viewer, id, { side: p.side, bush: p.bush, x: pos.x, y: pos.y })) continue;
    if (p.effects.ghost && id !== network.id && (!viewer || viewer.side !== p.side)) continue;
    // rAF time can lag slightly behind the event time, so clamp to [0, 1]
    var life = Math.max(0, Math.min(1, (b.until - t) / 1700));
    var pop = life > 0.9 ? Math.max(0.05, (1 - life) * 10) : 1;
    var size = worldFont(20, 34) * pop;
    var bx = pos.x + C.PLAYER_RADIUS + 18, by = pos.y - C.PLAYER_RADIUS - 40 - (p.carrying ? 20 : 0);
    ctx.globalAlpha = Math.min(1, life * 4);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath(); ctx.arc(bx, by, size * 0.75, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(bx - size * 0.5, by + size * 0.4); ctx.lineTo(bx - size * 0.9, by + size * 0.95); ctx.lineTo(bx - size * 0.1, by + size * 0.6); ctx.fill();
    ctx.font = Math.round(size) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#000';
    ctx.fillText(b.emoji, bx, by + 2);
    ctx.textBaseline = 'alphabetic';
  }
  ctx.globalAlpha = 1;
}

function drawParticles() {
  for (var i = 0; i < particles.length; i++) {
    var q = particles[i];
    if (q.owner && !playerFxVisible(q.owner)) continue;
    ctx.globalAlpha = Math.max(0, q.life / q.max);
    ctx.fillStyle = q.color;
    if (q.rect) {
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.spin * q.life * 3);
      ctx.fillRect(-q.size, -q.size * 0.5, q.size * 2, q.size);
      ctx.restore();
    } else {
      ctx.beginPath(); ctx.arc(q.x, q.y, q.size, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  for (var j = 0; j < floaters.length; j++) {
    var f = floaters[j];
    ctx.globalAlpha = Math.min(1, f.life * 2);
    outlinedText(f.text, f.x, f.y, worldFont(16, 30), f.color);
  }
  ctx.globalAlpha = 1;
}

function drawWorldHint(hint, me) {
  var pos = renderPos[network.id];
  var text = '[Boşluk] ' + hint + (!me.carrying && me.dashCd === 0 ? '   [Shift] Dash' : '');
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

// Mushroom by type: the artwork when loaded, otherwise the vector fallback.
// (x, y) and s match the vector version: stem base ~y + 0.42s, ~1.3s tall.
function drawShroom(type, x, y, s, alpha) {
  var im = ART.mushrooms[type];
  if (!artReady(im)) return drawMushroom(x, y, s, C.MUSHROOMS[type].color, alpha);
  var k = (s * 1.3) / Math.max(im.naturalWidth, im.naturalHeight);
  var w = im.naturalWidth * k, h = im.naturalHeight * k;
  ctx.save();
  if (alpha !== undefined) ctx.globalAlpha *= alpha;
  ctx.drawImage(im, x - w / 2, y + s * 0.42 - h, w, h);
  ctx.restore();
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

// Arrow pinned to the screen edge pointing at a world position when it's off-screen.
function drawEdgeArrow(myPos, tx, ty, color, label) {
  var dx = tx - myPos.x, dy = ty - myPos.y;
  var hw = view.w / 2 / cam.scale, hh = view.h / 2 / cam.scale;
  if (Math.abs(dx) < hw - 40 && Math.abs(dy) < hh - 40) return;   // on screen
  var a = Math.atan2(dy, dx);
  var ix = view.w / 2 - 34, iy = view.h / 2 - 34;
  var k = Math.min(ix / Math.abs(Math.cos(a) || 1e-6), iy / Math.abs(Math.sin(a) || 1e-6));
  var x = view.w / 2 + Math.cos(a) * k, y = view.h / 2 + Math.sin(a) * k;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(14, 0); ctx.lineTo(-8, -10); ctx.lineTo(-4, 0); ctx.lineTo(-8, 10);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.font = '600 11px Fredoka, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillText(label + ' ' + Math.round(Math.hypot(dx, dy) / 100) + 'm', x - Math.cos(a) * 28, y - Math.sin(a) * 28 + 4);
}

function drawCrateArrow(me, myPos) {
  var c = state.crates[me.side];
  if (c) drawEdgeArrow(myPos, c.x, c.y, c.color, '📦');
}

// When an enemy side is one mushroom from winning, point at its crate with a crown.
function drawLeaderArrow(me, myPos) {
  var lead = leaderSide(state);
  if (lead === null || lead === me.side) return;
  var c = state.crates[lead];
  if (c.mushrooms.length < state.winCount - 1) return;
  drawEdgeArrow(myPos, c.x, c.y, '#facc15', '👑');
}

function hudFont() { return Math.max(12, Math.min(16, view.h * 0.036)); }

function drawTimer() {
  var fs = hudFont() + 2;
  var mm = Math.floor(state.timer / 60), ss = state.timer % 60;
  var text = mm + ':' + (ss < 10 ? '0' : '') + ss;
  ctx.font = '700 ' + fs + 'px Fredoka, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  var w = ctx.measureText(text).width + 24, h = fs + 14;
  ctx.fillStyle = state.rush ? 'rgba(185,28,28,0.85)' : 'rgba(0,0,0,0.6)';
  roundRect(view.w / 2 - w / 2, 6, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.fillText(text, view.w / 2, 6 + h / 2 + 1);

  // team mode: how many of the capped mushrooms exist; once all are out only stealing is left
  if (state.mushroomCap) {
    var full = state.mushroomTotal >= state.mushroomCap;
    var t2 = '🍄 ' + state.mushroomTotal + '/' + state.mushroomCap + (full ? ' · hepsi çıktı' : '');
    ctx.font = '600 ' + (fs - 3) + 'px Fredoka, system-ui, sans-serif';
    var w2 = ctx.measureText(t2).width + 20, h2 = fs + 6;
    ctx.fillStyle = full ? 'rgba(180,83,9,0.85)' : 'rgba(0,0,0,0.5)';
    roundRect(view.w / 2 - w2 / 2, 6 + h + 4, w2, h2, h2 / 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(t2, view.w / 2, 6 + h + 4 + h2 / 2 + 1);
  }
  ctx.textBaseline = 'alphabetic';
}

// Scoreboard: compact list, top-left, sorted by crate count.
function drawScoreboard(me) {
  var fs = hudFont() - 1;
  var rowH = fs + 7;
  var rows = state.crates.slice().sort(function (a, b) { return b.mushrooms.length - a.mushrooms.length; });
  var maxRows = Math.max(3, Math.floor((view.h * 0.6) / rowH));
  rows = rows.slice(0, maxRows);
  var lead = leaderSide(state);
  ctx.font = '600 ' + fs + 'px Fredoka, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  var w = 0;
  var texts = rows.map(function (c) {
    var name = (lead === c.side ? '👑 ' : '') + (c.name.length > 10 ? c.name.slice(0, 9) + '…' : c.name);
    w = Math.max(w, ctx.measureText(name).width);
    return name;
  });
  var panelW = w + 26 + 60, panelH = rows.length * rowH + 10;
  var x0 = 8, y0 = 8;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  roundRect(x0, y0, panelW, panelH, 10);
  ctx.fill();
  for (var i = 0; i < rows.length; i++) {
    var c = rows[i];
    // rows slide to their new rank; a changed count bumps (feel.js)
    var anim = scoreRowAnim(c.side, i, c.mushrooms.length, rowH, frameDt);
    var y = y0 + 5 + anim.y + rowH / 2;
    var active = c.members.some(function (id) { return !!state.players[id]; });
    var carrier = state.mode !== 'teams' && state.players[c.members[0]] && state.players[c.members[0]].carrying;
    ctx.globalAlpha = active ? 1 : 0.45;
    if (me && c.side === me.side) {
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      roundRect(x0 + 3, y - rowH / 2 + 1, panelW - 6, rowH - 2, 6);
      ctx.fill();
    }
    ctx.fillStyle = c.color;
    ctx.beginPath(); ctx.arc(x0 + 13, y, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.fillText(texts[i], x0 + 24, y + 1);
    ctx.textAlign = 'right';
    if (anim.bump > 0.02) {
      ctx.save();
      var cx = x0 + panelW - 22;
      ctx.translate(cx, y + 1);
      ctx.scale(1 + anim.bump * 0.6, 1 + anim.bump * 0.6);
      ctx.fillStyle = anim.bump > 0.3 ? '#fde047' : '#fff';
      ctx.fillText(c.mushrooms.length + '/' + state.winCount, 0, 0);
      ctx.restore();
    } else {
      ctx.fillText(c.mushrooms.length + '/' + state.winCount, x0 + panelW - 22, y + 1);
    }
    if (carrier) {
      ctx.fillStyle = C.MUSHROOMS[carrier].color;
      ctx.beginPath(); ctx.arc(x0 + panelW - 11, y, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  ctx.textBaseline = 'alphabetic';
}

// Effect of the mushroom I'm carrying, bottom-center.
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

function drawCenterLabel(text) {
  var fs = hudFont() + 6;
  ctx.font = '700 ' + fs + 'px Fredoka, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.strokeText(text, view.w / 2, view.h * 0.3);
  ctx.fillStyle = '#fde047';
  ctx.fillText(text, view.w / 2, view.h * 0.3);
}

function drawControls(hint, t, me) {
  if (joy.id !== null) {
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(joy.bx, joy.by, joy.max, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.arc(joy.x, joy.y, joy.max * 0.42, 0, Math.PI * 2); ctx.fill();
  }
  if (!isTouch) return;

  // action button
  var pressed = t < actionBtn.pressedUntil;
  var hitting = hint && hint.indexOf('Vur') === 0;
  var blocked = hint === 'Korunuyor';
  ctx.fillStyle = !hint || blocked ? 'rgba(255,255,255,0.18)'
    : hitting ? (pressed ? 'rgba(234,88,12,0.95)' : 'rgba(234,88,12,0.8)')
    : (pressed ? 'rgba(101,163,13,0.95)' : 'rgba(101,163,13,0.8)');
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(actionBtn.x, actionBtn.y, actionBtn.r * (pressed ? 0.9 : 1), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff';
  var label = blocked ? 'Korunuyor' : hint || 'Al';
  var fs = Math.round(actionBtn.r * (label.length > 6 ? 0.3 : 0.4));
  ctx.font = '700 ' + fs + 'px Fredoka, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, actionBtn.x, actionBtn.y + 1);

  // dash button (disabled while carrying, stunned or on cooldown)
  var canDash = me && !me.carrying && me.stun === 0 && me.dashCd === 0;
  var dPressed = t < dashBtn.pressedUntil;
  ctx.fillStyle = canDash ? (dPressed ? 'rgba(14,165,233,0.95)' : 'rgba(14,165,233,0.75)') : 'rgba(255,255,255,0.12)';
  ctx.beginPath();
  ctx.arc(dashBtn.x, dashBtn.y, dashBtn.r * (dPressed ? 0.9 : 1), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (me && me.dashCd > 0) {
    ctx.strokeStyle = 'rgba(14,165,233,0.95)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(dashBtn.x, dashBtn.y, dashBtn.r - 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - me.dashCd / (gcfg('dashCooldown') * 1000)));
    ctx.stroke();
  }
  ctx.fillStyle = canDash ? '#fff' : 'rgba(255,255,255,0.5)';
  ctx.font = '700 ' + Math.round(dashBtn.r * 0.42) + 'px Fredoka, system-ui, sans-serif';
  ctx.fillText(me && me.carrying ? '🚫' : 'Dash', dashBtn.x, dashBtn.y + 1);
  ctx.textBaseline = 'alphabetic';
}

function drawLabel(text, x, y) {
  ctx.font = '600 15px Fredoka, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText(text, x, y);
}

// ---------------------------------------------------------------- helpers

// Text with a dark outline. An optional emoji is drawn to the left with
// fillText only: stroking color-emoji glyphs renders jagged boxes on Chrome/Android.
function outlinedText(text, x, y, size, color, emoji) {
  ctx.font = 'bold ' + size + 'px Fredoka, system-ui, sans-serif';
  ctx.textAlign = 'center';
  if (emoji) {
    var tw = text ? ctx.measureText(text).width : 0;
    var ew = size * 1.15;
    ctx.fillStyle = '#fff';
    ctx.fillText(emoji, x - tw / 2 - (text ? ew * 0.3 : 0), y);
    x += ew / 2;
    if (!text) return;
  }
  ctx.lineWidth = Math.max(3, size * 0.22);
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawStar(x, y, r) {
  ctx.fillStyle = '#fde047';
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (var i = 0; i < 10; i++) {
    var a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function emojiText(emoji, x, y, size) {
  ctx.font = size + 'px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.fillText(emoji, x, y);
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
  var color = C.PLAYER_COLORS[slot] || '#fff';
  if (state && state.mode === 'teams') {
    for (var id in state.players) {
      if (state.players[id].slot === slot) { color = C.TEAMS[state.players[id].side].color; break; }
    }
  }
  return '<b style="color:' + color + '">' + escapeHtml(name) + '</b>';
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
