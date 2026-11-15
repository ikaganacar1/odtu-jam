// Shared movement only: no scoring, player collisions, events or visual effects.
var MOVEMENT = (function () {
  var C = typeof module !== 'undefined' && module.exports ? require('./constants') : CONSTANTS;
  var STEP_MS = 1000 / 60;

  var relief = [
    [-0.34, -0.44, 0.25, 103], [0.44, 0.31, 0.24, 92],
    [0.39, -0.39, 0.22, -75], [-0.39, 0.40, 0.23, -70],
  ];

  function groundHeight(x, y, mapRadius) {
    var height = 0;
    for (var [cx, cy, width, amplitude] of relief) {
      var r = Math.min(width * mapRadius, 470);
      var u = ((x - cx * mapRadius) ** 2 + (y - cy * mapRadius) ** 2) / (r * r);
      if (u < 1) height += amplitude * (1 - u) ** 3;
    }
    return height;
  }

  function slopeSpeed(x, y, angle, radius) {
    var dx = Math.cos(angle) * 12, dy = Math.sin(angle) * 12;
    var slope = (groundHeight(x + dx, y + dy, radius) - groundHeight(x - dx, y - dy, radius)) / 24;
    return 1 - Math.max(-0.22, Math.min(0.22, slope * 0.72));
  }

  function dash(p, from, to, world) {
    var start = Math.max(from, p.dashStartedAt || from);
    var end = Math.min(to, p.dashUntil || 0);
    if (end <= start) return 0;
    var dt = Math.max(0, end - start) / 1000;
    dt *= slopeSpeed(p.x, p.y, p.dashAngle || 0, world.mapRadius);
    p.x += Math.cos(p.dashAngle || 0) * C.DASH_SPEED * dt;
    p.y += Math.sin(p.dashAngle || 0) * C.DASH_SPEED * dt;
    clampPosition(p, world);
    return (end - start) / 1000;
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
        speed *= slopeSpeed(p.x, p.y, angle, world.mapRadius);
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
    for (var base of world.crates || []) {
      var length = Math.hypot(base.x,base.y);
      if (!length) continue;
      var ux=base.x/length, uy=base.y/length;
      var dx=p.x-base.x,dy=p.y-base.y;
      var tentOffset=world.mapRadius-C.TENT_EDGE_MARGIN-length;
      var outward=dx*ux+dy*uy-tentOffset;
      var side=-dx*uy+dy*ux;
      var depth=C.TENT_HALF_DEPTH+C.PLAYER_RADIUS;
      var width=C.TENT_HALF_WIDTH+C.PLAYER_RADIUS;
      if(Math.abs(outward)>=depth || Math.abs(side)>=width) continue;
      var nextOutward=outward, nextSide=side;
      if(depth-Math.abs(outward)<width-Math.abs(side)) nextOutward=(outward>0?1:-1)*depth;
      else nextSide=(side>0?1:-1)*width;
      p.x+=(nextOutward-outward)*ux-(nextSide-side)*uy;
      p.y+=(nextOutward-outward)*uy+(nextSide-side)*ux;
    }
    var limit = world.mapRadius - C.PLAYER_RADIUS;
    var d = Math.hypot(p.x, p.y);
    if (d > limit) { p.x *= limit / d; p.y *= limit / d; }
  }

  return { STEP_MS: STEP_MS, step: step, dash: dash, groundHeight: groundHeight, slopeSpeed: slopeSpeed, clampPosition: clampPosition };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = MOVEMENT;
