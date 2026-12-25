// The lake: a camera that tilts as you scroll, a sitter whose heartbeats ring the
// water, and the sit's seal written around them. World units: the seal's outer
// ring is about 1; the sitter is at the origin; the camera orbits them.
(function (root) {
  'use strict';
  var Ink = root.Ink, sit = root.SITS.now, past = root.SITS.past, doc = root.document;
  var TAU = Math.PI * 2, SEAL = 2.25, OUTER = .445, REACH = .485, HERO_AT = 760, TOP = 89.9;
  var NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
  var THEMES = {
    night: { paper: [18, 22, 29], ink: [238, 233, 223], mtn: [206, 214, 226], mtnK: .6, lit: [251, 243, 223], warm: [244, 172, 86], stars: true, day: 0 },
    day: { paper: [243, 241, 235], ink: [44, 36, 30], mtn: [44, 36, 30], mtnK: 1, lit: [255, 252, 244], warm: [222, 146, 58], stars: false, day: 1 }
  };
  // Where the camera stands and how far the sit has come, at each part of the page.
  var STOPS = {
    hero: { pitch: 8.5, dist: 3.5, cx: .67, cy: .755, my: .77, t: HERO_AT, seal: 1, corona: 0, pads: 0, dawn: 0 },
    bell: { pitch: 34, dist: 3.4, cx: .67, cy: .56, my: .36, t: 0, seal: 1, corona: .5, pads: 0, dawn: 0 },
    dash: { pitch: TOP, dist: 3.35, cx: .67, cy: .5, my: .33, t: 290, seal: 1, corona: 1, pads: 0, dawn: 0 },
    slow: { pitch: TOP, dist: 3.35, cx: .67, cy: .5, my: .33, t: 405, seal: 1, corona: 1, pads: 0, dawn: 0 },
    move: { pitch: TOP, dist: 3.35, cx: .67, cy: .5, my: .33, t: 450, seal: 1, corona: 1, pads: 0, dawn: 0 },
    step: { pitch: TOP, dist: 3.35, cx: .67, cy: .5, my: .33, t: 930, seal: 1, corona: 1, pads: 0, dawn: 0 },
    close: { pitch: TOP, dist: 3.1, cx: .67, cy: .5, my: .33, t: 1200, seal: 1, corona: 0, pads: 0, dawn: .1 },
    gather: { pitch: 16.5, dist: 5.2, cx: .6, cy: .75, my: .7, t: 1200, seal: 1, corona: 0, pads: 1, dawn: .55 },
    end: { pitch: 10, dist: 6.4, cx: .7, cy: .56, my: .41, t: 1200, seal: 1, corona: 0, pads: 1, dawn: 1 }
  };
  var PAD_SPOTS = [[-1.9, .55], [1.95, -.7], [-1.45, -1.9], [1.3, -2.7], [3.6, -2.2], [-3.7, -1.3], [-.3, -3.9], [-2.9, -4.2], [2.7, -5.1], [5.2, -5.0], [.7, -7.0], [-4.9, -6.8]];

  var blocks = Array.prototype.slice.call(doc.querySelectorAll('section > div'));
  var glCanvas = doc.getElementById('water'), canvas = doc.getElementById('ink'), pen = canvas.getContext('2d');
  var water = root.Water.make(glCanvas);
  var W, H, focal, wide, stops = [], theme = 'night', season = 'winter', still = false;
  var cam = { pitch: 0, dist: 1, cx: 0, cy: 0 }, sin = 0, cos = 1, now = 0, last = 0;
  var rings = [], stir = 0, pointer = null, live = 0, arrived = 0, shown = {}, pads = [], falling = [];
  var minute = { on: false, blend: 0, began: null, holds: [], holding: false, light: 0, length: 60, done: false, startAngle: 0 };
  var beatAt = [0];
  sit.beats.forEach(function (rr) { beatAt.push(beatAt[beatAt.length - 1] + rr); });
  beatAt.shift();
  var beat = { i: 0, next: 0, last: -9 }, breathClock = 0, breath = .5, phase = Ink.moonPhase(new Date());

  function colors() { return THEMES[theme]; }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function hex(h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); }
  function unit(c) { return c.map(function (v) { return v / 255; }); }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function words(n) { return n < NUMBERS.length ? NUMBERS[n] : String(n); }
  function indexAt(list, t) { var lo = 0, hi = list.length - 1; while (lo < hi) { var m = (lo + hi + 1) >> 1; if (list[m] <= t) lo = m; else hi = m - 1; } return lo; }

  // --- the camera -------------------------------------------------------------

  function project(x, y, z) {
    var depth = cam.dist - y * sin - z * cos;
    return { x: cam.cx + focal * x / depth, y: cam.cy - focal * (y * cos - z * sin) / depth, depth: depth };
  }
  function onWater(px, py) {
    var a = (px - cam.cx) / focal, b = (cam.cy - py) / focal, dy = b * cos - sin;
    if (dy > -.004) return null;
    var t = cam.dist * sin / -dy;
    return { x: t * a, z: cam.dist * cos + t * (-cos - b * sin) };
  }
  function layout() {
    W = root.innerWidth; H = root.innerHeight; wide = W >= 820 && W > H;
    focal = wide ? Math.min(1.2 * H, .85 * W) : Math.min(.65 * H, 1.23 * W);
    var dpr = Math.min(root.devicePixelRatio || 1, 2);
    canvas.width = W * dpr; canvas.height = H * dpr;
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (water) { water.resize(W, H, Math.min(dpr, 1.5)); paintFar(); }
    var most = Math.max(0, doc.documentElement.scrollHeight - H);
    stops = Array.prototype.map.call(doc.querySelectorAll('[data-stop]'), function (el) {
      var box = el.getBoundingClientRect(), s = STOPS[el.dataset.stop];
      return { name: el.dataset.stop, at: Ink.clamp(box.top + root.scrollY + box.height / 2 - H / 2, 0, most), s: s };
    });
    stops[0].at = 0;
    drawPads();
  }
  function range() { return [-(wide ? .74 : .55) * W / focal - .2, (wide ? .45 : .55) * W / focal + .2]; }
  function paintFar() {
    var c = colors(), wanted = theme;
    root.Water.paintFar(range(), focal, Math.min(root.devicePixelRatio || 1, 1.5), c, function (picture) {
      if (wanted === theme) { water.far(picture); glCanvas.classList.add('ready'); }
    });
  }
  function moonAt() { return wide ? [.215, .285, .027] : [.27, .27, .036]; }

  // The view for this scroll position: a mix of the stops on either side of it.
  function view() {
    var y = root.scrollY, i = 0;
    while (i < stops.length - 2 && stops[i + 1].at <= y) i++;
    var a = stops[i], b = stops[i + 1], u = Ink.clamp((y - a.at) / Math.max(1, b.at - a.at), 0, 1);
    if (still) u = u < .5 ? 0 : 1;
    var k = Ink.smoothstep(Ink.clamp((u - .12) / .76, 0, 1)), out = {};
    ['pitch', 'dist', 'cx', 'cy', 'my', 'seal', 'corona', 'pads', 'dawn'].forEach(function (p) { out[p] = lerp(a.s[p], b.s[p], k); });
    var from = a.name === 'hero' ? HERO_AT * Ink.smoothstep(arrived) + live % 400 : a.s.t;
    out.t = lerp(from, b.s.t, Ink.smoothstep(Ink.clamp((u - .05) / .85, 0, 1)));
    if (!wide) { out.cx = .5; out.cy = out.my; }
    out.near = u < .5 ? a.name : b.name;
    return out;
  }

  function moonPx(moon) {
    var depth = cos - moon[1] * sin;
    return [cam.cx + focal * moon[0] / depth, cam.cy - focal * (moon[1] * cos + sin) / depth];
  }
  // Story text dissolves before it reaches the logo.
  function fadeUnderLogo() {
    blocks.forEach(function (b) {
      var top = b.getBoundingClientRect().top, mask = top < 108 ? 'linear-gradient(transparent ' + (72 - top).toFixed(0) + 'px, #000 ' + (108 - top).toFixed(0) + 'px)' : '';
      if (b.dataset.mask !== mask) { b.dataset.mask = mask; b.style.webkitMaskImage = b.style.maskImage = mask; }
    });
  }

  // --- rings on the water ----------------------------------------------------

  function ring(x, z, strength, speed, life) {
    rings.push({ x: x, z: z, born: now, reach: 0, strength: 0, most: strength, speed: speed, life: life });
    if (rings.length > 16) rings.shift();
  }
  function moveRings() {
    rings = rings.filter(function (r) { return now - r.born < r.life; });
    rings.forEach(function (r) {
      var age = now - r.born;
      r.reach = age * r.speed;
      r.strength = r.most * Math.min(1, r.reach / .3) * Math.pow(1 - age / r.life, 1.5);
    });
  }
  function shiftAt(r, x, z) {
    var out = 0;
    for (var i = 0; i < rings.length; i++) {
      var q = rings[i], d = (q.x === 0 && q.z === 0 ? r : Math.hypot(x - q.x, z - q.z)) - q.reach;
      if (d > .5 || d < -.5) continue;
      out += q.strength * Math.exp(-d * d * 42) * Math.sin(d * 34) * .016;
    }
    return out;
  }

  // --- the seal --------------------------------------------------------------

  function wobble(a, r) { return .0017 * (Math.sin(a * 5 + r * 40) * .6 + Math.sin(a * 11 + r * 90) * .4); }
  function sealPoint(r, a) {
    var w = (r + wobble(a, r)) * SEAL, x = Math.cos(a) * w, z = Math.sin(a) * w;
    if (rings.length) { var d = shiftAt(w, x, z); x += Math.cos(a) * d; z += Math.sin(a) * d; }
    return project(x, 0, z);
  }
  // A dash with round ends, as pulse draws it, laid flat on the water.
  var CAP = [[-1, 0], [-.8, .6], [-.4, .92], [0, 1]];
  function dash(r, from, to, width) {
    var h = width / 2, n = Math.max(1, Math.ceil((to - from) / .08)), spots = CAP.map(function (c) { return [from + c[0] * h / r, c[1] * h]; });
    for (var i = 1; i < n; i++) spots.push([lerp(from, to, i / n), h]);
    CAP.slice().reverse().forEach(function (c) { spots.push([to - c[0] * h / r, c[1] * h]); });
    spots.forEach(function (q, k) { var p = sealPoint(r + q[1], q[0]); if (k) pen.lineTo(p.x, p.y); else pen.moveTo(p.x, p.y); });
    for (var j = spots.length - 2; j > 0; j--) { var p = sealPoint(r - spots[j][1], spots[j][0]); pen.lineTo(p.x, p.y); }
    pen.closePath();
  }
  function line(r, from, to) {
    var n = Math.max(2, Math.ceil((to - from) / .06));
    for (var i = 0; i <= n; i++) { var p = sealPoint(r, lerp(from, to, i / n)); if (i) pen.lineTo(p.x, p.y); else pen.moveTo(p.x, p.y); }
  }
  function drawSeal(t, alpha) {
    if (alpha < .01) return;
    var ink = hex(sit.ink[theme]), secs = sit.ringSecs, angle = function (n, at) { return sit.startAngle + (at - n * secs) / secs * TAU; };
    pen.lineCap = 'round';
    pen.strokeStyle = rgba(ink, .8 * alpha); pen.lineWidth = Math.max(.8, 1.5 / 300 * SEAL * focal / cam.dist * .6);
    pen.beginPath(); line(OUTER, sit.startAngle + .07, sit.startAngle + TAU - .07); pen.stroke();
    pen.strokeStyle = rgba(ink, .16 * alpha); pen.lineWidth = 1; pen.beginPath();
    sit.radii.forEach(function (r, n) { if (t > n * secs + 1) line(r, angle(n, n * secs), angle(n, Math.min(t, (n + 1) * secs))); });
    pen.stroke();
    [0, 1].forEach(function (bold) {
      pen.fillStyle = rgba(ink, (bold ? 1 : .72) * alpha); pen.beginPath();
      sit.marks.forEach(function (m) { if (m[4] === bold && m[1] < t) dash(sit.radii[m[0]], angle(m[0], m[1]), angle(m[0], Math.max(m[1] + .3, Math.min(m[2], t))), m[3]); });
      pen.fill();
    });
    if (t > sit.settling) {
      var n = Math.floor(sit.settling / secs), a = angle(n, sit.settling), inner = sit.radii[n] - .025, p = sealPoint(inner, a), q = sealPoint(lerp(inner, REACH, Ink.smoothstep(Ink.clamp((t - sit.settling) / 34, 0, 1))), a);
      pen.strokeStyle = rgba(ink, .85 * alpha); pen.lineWidth = Math.max(1, focal / cam.dist * .0075); pen.beginPath(); pen.moveTo(p.x, p.y); pen.lineTo(q.x, q.y); pen.stroke();
    }
    sit.movements.forEach(function (at) {
      if (t < at) return;
      var m = Math.floor(at / secs), d = sealPoint(sit.radii[m] + .02, angle(m, at)), size = .0085 * SEAL * focal / d.depth;
      pen.fillStyle = rgba(ink, .9 * alpha); pen.beginPath(); pen.ellipse(d.x, d.y, size, Math.max(.8, size * sin), 0, 0, TAU); pen.fill();
    });
  }
  // The last 96 beats around the seal, longer where the gap between beats was longer.
  function drawCorona(t, alpha) {
    if (alpha < .01) return;
    var i = indexAt(beatAt, t), from = Math.max(0, i - 95), recent = sit.beats.slice(from, i + 1).reverse(), ink = hex(sit.ink[theme]);
    if (recent.length < 2) return;
    var mean = recent.reduce(function (a, b) { return a + b; }) / recent.length, spread = Math.max.apply(null, recent.map(function (r) { return Math.abs(r - mean); }).concat(.025));
    var pop = Math.exp(-(now - beat.last) / .3) * .025, base = OUTER + .044 + .02 * breath;
    pen.lineWidth = Math.max(1, focal / cam.dist * .006);
    recent.forEach(function (rr, k) {
      var age = k / 96, a = -Math.PI / 2 + k * TAU / 96, len = .016 + .07 * (.5 + .5 * (rr - mean) / spread) + pop * (1 - age), p = sealPoint(base, a), q = sealPoint(base + len, a);
      pen.strokeStyle = rgba(ink, (.16 + .42 * (1 - age)) * alpha); pen.beginPath(); pen.moveTo(p.x, p.y); pen.lineTo(q.x, q.y); pen.stroke();
    });
  }

  // --- past sits, floating ----------------------------------------------------

  function drawPads() {
    pads = past.map(function (p, i) {
      function arc(r, from, to, step) {
        var n = Math.max(1, Math.ceil((to - from) / step)), points = [];
        for (var k = 0; k <= n; k++) { var a = lerp(from, to, k / n); points.push([Math.cos(a) * r / OUTER, Math.sin(a) * r / OUTER]); }
        return points;
      }
      var turn = function (m, t) { return p.startAngle + (t - m[0] * p.ringSecs) / p.ringSecs * TAU; };
      var arcs = p.radii.map(function (r, n) {
        var marks = p.marks.filter(function (m) { return m[0] === n; });
        return { width: marks.reduce(function (sum, m) { return sum + m[3]; }, 0) / Math.max(1, marks.length) / OUTER, paths: marks.map(function (m) { return arc(r, turn(m, m[1]), turn(m, m[2]), .16); }) };
      });
      arcs.push({ width: .011, paths: [arc(OUTER, p.startAngle + .07, p.startAngle + TAU - .07, .12)] });
      return { sit: p, ink: hex(p.ink[theme]), arcs: arcs, x: PAD_SPOTS[i][0], z: PAD_SPOTS[i][1], size: .5 + Math.min(p.minutes, 45) / 45 * .32, sway: i * 1.7 };
    });
  }
  function floatPads(alpha) {
    pads.forEach(function (p) { p.at = null; });
    if (alpha < .01) return;
    pen.lineCap = 'round';
    pads.forEach(function (p, i) {
      var drift = still ? 0 : now, x = p.x + Math.sin(drift * .13 + p.sway) * .05, z = p.z + Math.cos(drift * .11 + p.sway) * .05, at = project(x, 0, z);
      if (at.depth < .8) return;
      var s = focal / at.depth * p.size, tilt = Math.max(.02, sin + (at.y - cam.cy) / focal * cos);
      var seen = Ink.clamp(alpha * 1.6 - i * .05, 0, 1) * Ink.clamp(1.2 - at.depth / 20, .4, 1);
      pen.strokeStyle = rgba(p.ink, seen.toFixed(3));
      p.arcs.forEach(function (ring) {
        pen.lineWidth = Math.max(.7, ring.width * s * (.3 + .7 * tilt));
        pen.beginPath();
        ring.paths.forEach(function (path) {
          path.forEach(function (q, k) { var o = project(x + q[0] * p.size, 0, z + q[1] * p.size); if (k) pen.lineTo(o.x, o.y); else pen.moveTo(o.x, o.y); });
        });
        pen.stroke();
      });
      p.at = { x: at.x, y: at.y, rx: s, ry: s * tilt };
    });
  }

  // --- the sitter -------------------------------------------------------------

  function figure(g, s, ox, oy) {
    var c = colors(), cream = c.ink, paper = c.paper, rise = .007 * breath;
    function at(x, y, z) { return { x: ox + x * s, y: oy - y * s * cos + z * s * sin }; }
    function oval(p, rx, rz) { g.beginPath(); g.ellipse(p.x, p.y, rx * s, Math.max(.6, rz * s * sin), 0, 0, TAU); }
    g.lineCap = 'round'; g.lineJoin = 'round';
    function slab(p) {
      g.beginPath();
      for (var i = 0; i <= 48; i++) {
        var a = i / 48 * TAU, k = 1 + .035 * Math.sin(a * 3 + 1) + .02 * Math.sin(a * 7 + 2), x = p.x + Math.cos(a) * .44 * s * k, y = p.y + Math.sin(a) * .345 * s * sin * k;
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.closePath();
    }
    var top = at(0, .05, 0), foot = at(0, 0, 0);
    g.fillStyle = rgba(c.day ? [172, 166, 156] : [22, 26, 33], 1);
    for (var d = 0; d <= 1; d += .125) { slab({ x: foot.x, y: lerp(foot.y, top.y, d) }); g.fill(); }
    g.fillStyle = rgba(c.day ? [212, 206, 196] : [35, 40, 49], 1); slab(top); g.fill();
    g.strokeStyle = rgba(cream, .3); g.lineWidth = Math.max(.7, s * .0045); slab(top); g.stroke();
    var a = at(-.4, .065, .16), b = at(.12, .065, .27);
    g.strokeStyle = rgba(cream, .75); g.lineWidth = s * .011; g.beginPath(); g.moveTo(a.x, a.y); g.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 + s * .006, b.x, b.y); g.stroke();

    // Knees wide on the stone, arms falling from round shoulders into the lap.
    var seat = at(0, .08, .03 + .045 * sin), rx = .275 * s, ry = (.19 * sin + .03 * cos) * s;
    function side(m) {
      var neck = at(.035 * m, .335 + rise, 0), round = at(.125 * m, .315 + rise, 0), arm = at(.165 * m, .2, .02), hip = at(.15 * m, .12, .03), knee = { x: seat.x + rx * m, y: seat.y };
      return [neck, round, arm, hip, knee, at(.23 * m, .13, .05)];
    }
    var L = side(-1), R = side(1);
    function robe() {
      g.beginPath(); g.moveTo(L[0].x, L[0].y);
      g.quadraticCurveTo(L[1].x, L[1].y, L[2].x, L[2].y); g.quadraticCurveTo(L[3].x, L[3].y, L[5].x, L[5].y); g.quadraticCurveTo(L[4].x, L[5].y, L[4].x, L[4].y);
      g.ellipse(seat.x, seat.y, rx, ry, 0, Math.PI, 0, true);
      g.quadraticCurveTo(R[4].x, R[5].y, R[5].x, R[5].y); g.quadraticCurveTo(R[3].x, R[3].y, R[2].x, R[2].y); g.quadraticCurveTo(R[1].x, R[1].y, R[0].x, R[0].y);
      g.closePath();
    }
    g.fillStyle = rgba(paper, 1); g.beginPath(); g.ellipse(seat.x, seat.y, rx, ry, 0, 0, TAU); g.fill(); robe(); g.fill();
    g.fillStyle = rgba(cream, lerp(.17, .36, sin * sin)); g.beginPath(); g.ellipse(seat.x, seat.y, rx, ry, 0, 0, TAU); g.fill();
    if (sin < .9) { g.fillStyle = rgba(cream, .17 * (1 - sin)); robe(); g.fill(); }
    g.strokeStyle = rgba(cream, .9); g.lineWidth = s * .012; g.globalAlpha = 1 - Math.pow(sin, 6);
    g.beginPath(); g.moveTo(L[0].x, L[0].y); g.quadraticCurveTo(L[1].x, L[1].y, L[2].x, L[2].y); g.quadraticCurveTo(L[3].x, L[3].y, L[5].x, L[5].y); g.quadraticCurveTo(L[4].x, L[5].y, L[4].x, L[4].y); g.ellipse(seat.x, seat.y, rx, ry, 0, Math.PI, Math.PI * .4, true); g.stroke();
    g.lineWidth = s * .006;
    g.beginPath(); g.moveTo(R[0].x, R[0].y); g.quadraticCurveTo(R[1].x, R[1].y, R[2].x, R[2].y); g.quadraticCurveTo(R[3].x, R[3].y, R[5].x, R[5].y); g.quadraticCurveTo(R[4].x, R[5].y, R[4].x, R[4].y); g.ellipse(seat.x, seat.y, rx, ry, 0, 0, Math.PI * .4); g.stroke();
    g.globalAlpha = 1;
    if (sin > .5) { g.strokeStyle = rgba(cream, .85 * Math.pow(sin, 6)); g.lineWidth = s * .008; g.beginPath(); g.ellipse(seat.x, seat.y, rx, ry, 0, 0, TAU); g.stroke(); }
    var h1 = at(-.1, .16, .09), h2 = at(.1, .16, .09), lap = at(0, .085, .16), v1 = at(.05, .3, .05), v2 = at(-.02, .17, .1);
    g.strokeStyle = rgba(cream, .5); g.beginPath(); g.moveTo(h1.x, h1.y); g.quadraticCurveTo(lap.x, lap.y, h2.x, h2.y); g.moveTo(v1.x, v1.y); g.quadraticCurveTo(v1.x - s * .01, (v1.y + v2.y) / 2, v2.x, v2.y); g.stroke();

    var lamp = at(.345, .11, .1), w = .034 * s, h = (.05 * cos + .034 * sin) * s;
    g.fillStyle = rgba(c.warm, .96); g.beginPath(); g.ellipse(lamp.x, lamp.y, w, h, 0, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,243,214,.6)'; g.beginPath(); g.ellipse(lamp.x, lamp.y + h * .12, w * .45, h * .5, 0, 0, TAU); g.fill();
    g.strokeStyle = rgba(cream, .9 * (1 - sin * sin)); g.lineWidth = s * .008; g.beginPath(); g.moveTo(lamp.x - w * .7, lamp.y - h * .92); g.lineTo(lamp.x + w * .7, lamp.y - h * .92); g.moveTo(lamp.x - w * .7, lamp.y + h * .92); g.lineTo(lamp.x + w * .7, lamp.y + h * .92); g.stroke();

    var brim = at(0, .365 + rise, 0), tip = at(0, .47 + rise, 0), bx = .205 * s, by = Math.max(bx * sin, .012 * s), lift = brim.y - tip.y;
    g.fillStyle = rgba(c.day ? [104, 93, 82] : paper, .95); g.beginPath(); g.ellipse(brim.x, brim.y + .035 * s * cos, .06 * s, .05 * s * cos + .01 * s, 0, 0, TAU); g.fill();
    g.fillStyle = rgba(cream, 1); g.beginPath(); g.ellipse(brim.x, brim.y, bx, by, 0, 0, TAU); g.fill();
    if (lift > by) {
      var ta = Math.asin(by / lift), tx = bx * Math.cos(ta), ty = by * Math.sin(ta);
      g.beginPath(); g.moveTo(brim.x - tx, brim.y - ty); g.quadraticCurveTo(brim.x - tx * .35, tip.y + lift * .3, tip.x, tip.y); g.quadraticCurveTo(brim.x + tx * .35, tip.y + lift * .3, brim.x + tx, brim.y - ty); g.closePath(); g.fill();
    }
    g.strokeStyle = rgba(paper, .3); g.lineWidth = Math.max(.6, s * .0035); g.beginPath();
    for (var i = 0; i < 18; i++) {
      var ang = i / 18 * TAU + .1, ex = brim.x + Math.cos(ang) * bx * .97, ey = brim.y + Math.sin(ang) * by * .97;
      if (Math.sin(ang) < -.05 && lift > by * .8) continue;
      g.moveTo(lerp(tip.x, ex, .12), lerp(tip.y, ey, .12)); g.lineTo(ex, ey);
    }
    g.stroke();
    if (sin > .5) { g.strokeStyle = rgba(paper, .3 * (sin - .5) * 2); [.36, .7].forEach(function (k) { g.beginPath(); g.ellipse(lerp(tip.x, brim.x, k), lerp(tip.y, brim.y, k), bx * k, by * k, 0, 0, TAU); g.stroke(); }); }
    return lamp;
  }
  var twin = doc.createElement('canvas'), twinPen = twin.getContext('2d');
  function drawSitter() {
    var s = focal / cam.dist, o = project(0, 0, 0), c = colors();
    var seen = Math.pow(cos, 3) * .34;
    if (seen > .02) {
      var w = Math.ceil(s * 1.2), h = Math.ceil(s * .66);
      if (twin.width !== w || twin.height !== h) { twin.width = w; twin.height = h; }
      twinPen.setTransform(1, 0, 0, 1, 0, 0); twinPen.clearRect(0, 0, w, h);
      figure(twinPen, s, w / 2, h - s * .1);
      pen.save(); pen.globalAlpha = seen;
      var waterline = o.y + .34 * s * sin, slice = 2, foot = h - s * .1;
      for (var y = 0; y < foot; y += slice) {
        var z = .34 + y / (s * Math.max(sin, .12)), shift = shiftAt(z, 0, z) * s * 1.4 + Math.sin(y * .22 + now * 1.6) * (.4 + stir * 7) * (y / foot);
        pen.globalAlpha = seen * (1 - y / foot * .75);
        pen.drawImage(twin, 0, foot - y - slice, w, slice, o.x - w / 2 + shift, waterline + y, w, slice);
      }
      pen.restore();
    }
    var lamp = figure(pen, s, o.x, o.y), size = s * .52, g = pen.createRadialGradient(lamp.x, lamp.y, 0, lamp.x, lamp.y, size), k = c.day ? .5 : 1;
    g.addColorStop(0, rgba(c.warm, .4 * k)); g.addColorStop(.28, rgba(c.warm, .14 * k)); g.addColorStop(1, rgba(c.warm, 0));
    pen.globalAlpha = .82 + .18 * breath; pen.fillStyle = g; pen.beginPath(); pen.arc(lamp.x, lamp.y, size, 0, TAU); pen.fill(); pen.globalAlpha = 1;
  }

  // --- the season -------------------------------------------------------------

  function scatter() {
    var random = Ink.seeded('fall-' + season), count = { winter: 46, spring: 22, summer: 16, autumn: 16 }[season];
    falling = [];
    for (var i = 0; i < count; i++) falling.push({ x: (random() - .5) * 7, z: 1.6 - random() * 6.5, y: random() * 2.6, v: .12 + random() * .14, sway: random() * TAU, size: .006 + Math.pow(random(), 2) * .011, landed: -9, hue: i % 4 });
  }
  function drawSeason(dt) {
    if (still) return;
    var c = colors(), tint = { winter: c.day ? [130, 142, 162] : [246, 246, 252], spring: c.day ? [214, 140, 160] : [232, 176, 188], summer: c.day ? [196, 160, 80] : [214, 236, 120] }[season];
    var leaves = [[184, 101, 63], [201, 138, 62], [158, 90, 58], [209, 160, 90]];
    falling.forEach(function (f) {
      var color = tint || leaves[f.hue], age = now - f.landed;
      if (season === 'summer') f.y = .25 + .2 * Math.sin(now * .3 + f.sway) + f.v;
      else if (age > 1.4) f.y -= f.v * dt * (season === 'winter' ? 1 : 1.4);
      if (f.y <= 0 && age > 1.4) { f.landed = now; f.y = 0; age = 0; }
      var x = f.x + Math.sin(now * .5 + f.sway) * .16, p = project(x, Math.max(0, f.y), f.z);
      if (p.depth < .35) return;
      if (age < 1.4 && season !== 'summer') {
        var k = age / 1.4, r = .09 * k * focal / p.depth;
        pen.strokeStyle = rgba(color, .3 * (1 - k)); pen.lineWidth = 1; pen.beginPath(); pen.ellipse(p.x, p.y, r, Math.max(.4, r * sin), 0, 0, TAU); pen.stroke();
        if (age + dt >= 1.4) { f.y = 2.6; f.x = (Math.random() - .5) * 7; }
        return;
      }
      var size = Math.min(7, f.size * focal / p.depth), glow = season === 'summer' ? Math.pow(.5 + .5 * Math.sin(now * .9 + f.sway * 3), 3) : 1;
      pen.fillStyle = rgba(color, (season === 'winter' ? .7 : .8) * glow * Ink.clamp((2.6 - f.y) * 3, 0, 1) * Ink.clamp((p.depth - .35) * 1.2, 0, 1));
      pen.beginPath();
      if (season === 'winter') pen.arc(p.x, p.y, size * .8, 0, TAU);
      else if (season === 'summer') pen.arc(p.x, p.y, Math.max(1.2, size * .6), 0, TAU);
      else pen.ellipse(p.x, p.y, size * 1.3, size * .6 * (.4 + .6 * Math.abs(Math.sin(now * .8 + f.sway))), now * .4 + f.sway, 0, TAU);
      pen.fill();
    });
  }

  // --- one minute without a strap ----------------------------------------------

  function hourAngle(d) { return ((d.getHours() % 12) + d.getMinutes() / 60) / 12 * TAU - Math.PI / 2; }
  function drawMinute(dt) {
    if (minute.blend < .01) return;
    var ink = hex(past[1].ink[theme]), at = minute.began === null ? 0 : Math.min(minute.length, now - minute.began), r = .392, o = project(0, 0, 0), s = focal / cam.dist;
    minute.light += ((minute.holding ? 1 : 0) - minute.light) * (1 - Math.exp(-dt / (minute.holding ? 1.5 : 1.9)));
    var size = s * (.55 + .75 * minute.light), g = pen.createRadialGradient(o.x, o.y, 0, o.x, o.y, size);
    g.addColorStop(0, rgba(ink, .2 * minute.blend)); g.addColorStop(.72, rgba(ink, .1 * minute.blend)); g.addColorStop(1, rgba(ink, 0));
    pen.fillStyle = g; pen.beginPath(); pen.arc(o.x, o.y, size, 0, TAU); pen.fill();
    pen.lineCap = 'round'; pen.strokeStyle = rgba(ink, .7 * minute.blend); pen.lineWidth = 1.6;
    pen.beginPath(); line(OUTER, minute.startAngle + .07, minute.startAngle + TAU - .07); pen.stroke();
    var angle = function (t) { return minute.startAngle + .07 + t / minute.length * (TAU - .14); };
    if (at > 0) { pen.strokeStyle = rgba(ink, .2 * minute.blend); pen.lineWidth = 1; pen.beginPath(); line(r, angle(0), angle(at)); pen.stroke(); }
    pen.fillStyle = rgba(ink, minute.blend); pen.beginPath();
    minute.holds.forEach(function (h) { dash(r, angle(h[0]), angle(Math.max(h[0] + minute.length * .006, h[1] === null ? at : h[1])), .0145); });
    pen.fill();
    if (minute.began !== null && at >= minute.length && !minute.done) finishMinute();
  }
  function hold() {
    if (!minute.on || minute.done || minute.holding) return;
    if (minute.began === null) { minute.began = now; ring(0, 0, 1.2, .5, 5); bell(); say('minute-ask', ''); say('minute-more', ''); }
    minute.holding = true; minute.holds.push([now - minute.began, null]);
  }
  function release() {
    if (!minute.holding) return;
    minute.holding = false; minute.holds[minute.holds.length - 1][1] = Math.min(minute.length, now - minute.began);
  }
  function finishMinute() {
    release(); minute.done = true; ring(0, 0, 1.4, .5, 5); bell();
    var n = minute.holds.length;
    say('minute-ask', 'One minute, ' + words(n) + (n === 1 ? ' breath.' : ' breaths.'));
    say('minute-more', 'With a strap, pulse writes a ring like this every five minutes, and your heart is in it too.');
    doc.body.classList.add('minute-done');
  }
  function startMinute() {
    Object.assign(minute, { on: true, began: null, holds: [], holding: false, light: 0, done: false, startAngle: hourAngle(new Date()) });
    doc.body.classList.add('in-minute'); doc.body.classList.remove('minute-done');
    say('minute-ask', 'Hold anywhere as you breathe in, and let go as you breathe out.');
    say('minute-more', 'The minute starts with your first breath.');
    doc.querySelector('main').inert = true;
    doc.getElementById('minute').hidden = false;
    doc.getElementById('minute-leave').focus({ preventScroll: true });
  }
  function leaveMinute() {
    release(); minute.on = false;
    doc.body.classList.remove('in-minute', 'minute-done');
    doc.querySelector('main').inert = false;
    doc.getElementById('minute').hidden = true;
    doc.getElementById('minute-open').focus({ preventScroll: true });
  }

  // --- sound: the CLI's bowl ----------------------------------------------------

  var audio = null, sound = false;
  function bell() {
    if (!sound || !audio) return;
    var at = audio.currentTime, partials = [[1, 1, .6], [1.004, .6, .6], [2.76, .5, .9], [5.4, .25, 1.4], [8.93, .12, 2]];
    partials.forEach(function (p) {
      var o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = 262 * p[0];
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(.25 * p[1] / 2.47, at + .005); g.gain.setTargetAtTime(0, at + .005, 1 / p[2]);
      o.connect(g).connect(audio.destination); o.start(at); o.stop(at + 6);
    });
  }

  // --- every frame ---------------------------------------------------------------

  function say(id, text) { var el = doc.getElementById(id); if (el.textContent !== text) el.textContent = text; }
  function place(id, x, y, alpha) { var el = doc.getElementById(id); el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translateX(-50%)'; el.style.opacity = alpha.toFixed(2); }
  function beats(t, dt) {
    if (still) return;
    if (Math.abs(beatAt[beat.i] - t) > 12) beat.i = indexAt(beatAt, t);
    if (now >= beat.next) {
      if (!minute.on) { ring(0, 0, .85, .5, 5.5); beat.last = now; }
      beat.i = (beat.i + 1) % sit.beats.length; beat.next = now + sit.beats[beat.i];
    }
    breathClock += dt;
    if (Math.abs(breathClock - t) > 20) breathClock = t;
    var i = indexAt(sit.breath.map(function (b) { return b[0]; }), breathClock), b = sit.breath[i], next = sit.breath[i + 1], into = breathClock - b[0];
    breath = into < b[1] ? .5 - .5 * Math.cos(Math.PI * into / b[1]) : next ? .5 + .5 * Math.cos(Math.PI * Ink.clamp((into - b[1]) / (next[0] - b[0] - b[1]), 0, 1)) : 0;
  }
  function cross(t) {
    var was = shown.t;
    shown.t = t;
    if (was === undefined || minute.on || still || arrived < 1) return;
    if (was > 8 && t <= 8) { ring(0, 0, 1.5, .55, 5); bell(); }
    if (was < 1192 && t >= 1192) { ring(0, 0, 1.5, .55, 5); bell(); }
    var moved = sit.movements[0];
    if (was < moved && t >= moved) { stir = Math.min(1, stir + .35); ring(.2, .2, 1.1, .6, 3); ring(-.15, .1, .8, .7, 3); }
  }
  function frame(ms) {
    var dt = Math.min(.05, (ms - last) / 1000 || .016); last = ms;
    if (!still) now += dt;
    live += still ? 0 : dt;
    arrived = still ? 1 : Math.min(1, arrived + dt / 4.2);
    stir *= Math.exp(-dt / 1.3);
    minute.blend += ((minute.on ? 1 : 0) - minute.blend) * (still ? 1 : 1 - Math.exp(-dt / .45));
    var v = view(), m = Ink.smoothstep(Ink.clamp(minute.blend, 0, 1));
    cam.pitch = lerp(v.pitch, TOP, m) * Math.PI / 180;
    cam.dist = lerp(v.dist, wide ? 4.1 : 3.5, m); cam.cx = lerp(v.cx, .5, m) * W; cam.cy = lerp(v.cy, .41, m) * H;
    sin = Math.sin(cam.pitch); cos = Math.cos(cam.pitch);
    beats(v.t, dt); cross(v.t); moveRings();
    var c = colors(), moon = moonAt(), r = range();
    if (water) water.draw(
      { uTime: still ? 0 : now, uStir: still ? 0 : stir, uBreath: breath, uDawn: v.dawn * (1 - m), uDay: c.day, uMtnK: c.mtnK, uPhase: phase, uLamp: c.day ? .55 : 1 },
      { uCenter: [cam.cx, cam.cy], uMoonPx: moonPx(moon), uCam: [cam.pitch, cam.dist, focal], uPaper: unit(c.paper), uMtn: unit(c.mtn), uInk: unit(c.ink), uLit: unit(c.lit), uWarm: unit(c.warm), uMoon: moon, uPano: [r[0], r[1], root.Water.PANO_TOP] },
      still ? [] : rings);
    pen.clearRect(0, 0, W, H);
    floatPads(v.pads * (1 - m));
    drawSeal(v.t, v.seal * (1 - m));
    drawCorona(v.t, v.corona * (1 - m));
    drawMinute(dt);
    drawSitter();
    drawSeason(dt);
    captions(v, moon, m);
    fadeUnderLogo();
    root.requestAnimationFrame(frame);
  }
  function captions(v, moon, m) {
    var clear = Ink.clamp((24 - cam.pitch * 57.3) / 8, 0, 1) * (1 - m);
    var up = moonPx(moon);
    place('moon-caption', up[0], up[1] + moon[2] * focal + 16, v.near === 'hero' ? clear : 0);
    var inSit = ['dash', 'slow', 'move', 'step', 'close'].indexOf(v.near) >= 0 && !minute.on;
    var mins = Math.round(v.t / 60);
    say('clock', mins < 1 ? 'the first breath' : v.t >= 1199 ? 'twenty minutes' : words(mins) + (mins === 1 ? ' minute in' : ' minutes in'));
    place('clock', cam.cx, Math.min(H - 34, cam.cy + (v.near === 'close' ? 1.12 : 1.36) * focal / cam.dist), inSit ? .72 : 0);
    var tag = doc.getElementById('tag'), hit = null;
    if (pointer && !minute.on && v.pads > .6) pads.forEach(function (p) { if (p.at && Math.pow((pointer.x - p.at.x) / p.at.rx, 2) + Math.pow((pointer.y - p.at.y) / Math.max(12, p.at.ry), 2) < 1) hit = hit || p; });
    tag.style.opacity = hit ? 1 : 0;
    if (hit) {
      var day = new Date(hit.sit.startedAt), date = hit.sit.startedAt.slice(0, 10).split('-');
      say('tag', hit.sit.practice.replace('-', ' ') + ', ' + words(hit.sit.minutes) + ' minutes. ' + ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][date[1] - 1] + ' ' + Number(date[2]) + ', ' + Ink.phaseName(Ink.moonPhase(day)) + '.');
      tag.style.transform = 'translate(' + hit.at.x + 'px,' + (hit.at.y - hit.at.ry - 14) + 'px) translate(-50%,-100%)';
    }
  }

  // --- hands ------------------------------------------------------------------------

  var lastDrop = { x: -999, y: -999, at: 0 };
  root.addEventListener('pointermove', function (e) {
    var from = pointer; pointer = { x: e.clientX, y: e.clientY };
    if (still || minute.on || !from) return;
    var gone = Math.hypot(pointer.x - from.x, pointer.y - from.y);
    if (!onWater(pointer.x, pointer.y)) return;
    stir = Math.min(1, stir + gone / 1100);
    if (Math.hypot(pointer.x - lastDrop.x, pointer.y - lastDrop.y) > 70 && now - lastDrop.at > .12) {
      var p = onWater(pointer.x, pointer.y);
      if (Math.hypot(p.x, p.z) < 9) ring(p.x, p.z, .5, .6, 2.2);
      lastDrop = { x: pointer.x, y: pointer.y, at: now };
    }
  }, { passive: true });
  root.addEventListener('pointerdown', function (e) {
    if (minute.on) { if (!e.target.closest('button')) hold(); return; }
    pointer = { x: e.clientX, y: e.clientY };
    if (still || e.target.closest('a, button, select, dialog, details')) return;
    var p = onWater(e.clientX, e.clientY);
    if (p) ring(p.x, p.z, 1, .6, 3.5);
  });
  ['pointerup', 'pointercancel', 'blur'].forEach(function (n) { root.addEventListener(n, release); });
  root.addEventListener('keydown', function (e) {
    if (!minute.on) return;
    if (e.key === 'Escape') leaveMinute();
    if (e.key === ' ' && !minute.done) { e.preventDefault(); if (!e.repeat) hold(); }
  });
  root.addEventListener('keyup', function (e) { if (e.key === ' ' && minute.on && !minute.done) { e.preventDefault(); release(); } });
  doc.addEventListener('contextmenu', function (e) { if (minute.on) e.preventDefault(); });

  root.Lake = {
    theme: function (name) { theme = name; doc.documentElement.dataset.theme = name; if (water) paintFar(); drawPads(); },
    season: function (name) { season = name; scatter(); },
    still: function (on) { still = on; doc.documentElement.classList.toggle('still', on); if (on) { rings = []; breath = .5; } },
    minuteLength: function (secs) { minute.length = secs; },
    sound: function (on) { sound = on; if (on) { audio = audio || new AudioContext(); audio.resume(); bell(); } },
    startMinute: startMinute, leaveMinute: leaveMinute, layout: layout,
    start: function () {
      say('moon-caption', 'Tonight, ' + Ink.phaseName(phase));
      scatter(); layout();
      root.addEventListener('resize', layout);
      new ResizeObserver(layout).observe(doc.querySelector('main'));
      root.requestAnimationFrame(frame);
    }
  };
})(window);
