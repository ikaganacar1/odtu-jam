// Shared movement only: no scoring, player collisions, events or visual effects.
var MOVEMENT = (function () {
  var C = typeof module !== 'undefined' && module.exports ? require('./constants') : CONSTANTS;
  var STEP_MS = 1000 / 60;

  function dash(p, from, to, world) {
    var start = Math.max(from, p.dashStartedAt || from);
    var end = Math.min(to, p.dashUntil || 0);
    if (end <= start) return 0;
    var dt = Math.max(0, end - start) / 1000;
    p.x += Math.cos(p.dashAngle || 0) * C.DASH_SPEED * dt;
    p.y += Math.sin(p.dashAngle || 0) * C.DASH_SPEED * dt;
    clampPosition(p, world);
    return dt;
  }

  function step(p, input, dt, now, world) {
    if (dt <= 0) return p;
    if (now < p.stunUntil) {
      p.vx = p.vy = 0;
    } else {
      var tvx = 0, tvy = 0;
      if (input.moving) {
        var angle = input.angle;
        var speed = C.PLAYER_SPEED;
        if (p.carrying === 'reverse') angle += Math.PI;
        if (p.carrying === 'dizzy') angle += Math.sin(now / 180) * 1.3;
        if (p.carrying === 'speed') speed *= C.SPEED_MULT;
        if (p.carrying === 'slow') speed *= C.SLOW_MULT;
        if (world.muds.some(function (m) { return Math.hypot(p.x - m.x, p.y - m.y) < m.r; })) speed *= C.MUD_MULT;
        p.facing = angle;
        tvx = Math.cos(angle) * speed;
        tvy = Math.sin(angle) * speed;
      }
      var k = Math.min(1, dt / C.ACCEL_TIME);
      p.vx = (p.vx || 0) + (tvx - (p.vx || 0)) * k;
      p.vy = (p.vy || 0) + (tvy - (p.vy || 0)) * k;
      if (Math.abs(p.vx) < 1 && Math.abs(p.vy) < 1 && !input.moving) p.vx = p.vy = 0;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    clampPosition(p, world);
    return p;
  }

  function clampPosition(p, world) {
    var limit = world.mapRadius - C.PLAYER_RADIUS;
    var d = Math.hypot(p.x, p.y);
    if (d > limit) { p.x *= limit / d; p.y *= limit / d; }
  }

  return { STEP_MS: STEP_MS, step: step, dash: dash };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = MOVEMENT;
