// The lake: one camera, one stretch of water. The page's scroll, a sit, a seal
// looked into and the one-minute breath are all places the camera glides to.
// World units: a seal's outer ring is about 1, and the stone is at the origin.
(function (root) {
  'use strict';
  var Ink = root.Ink, Draw = root.Figures, Song = root.Song, SITS = root.SITS, doc = root.document;
  var TAU = Math.PI * 2, SEAL = 2.25, OUTER = .445, REACH = .485, HERO_AT = 760, TOP = 89.9;
  var rgba = Draw.rgba, lerp = Draw.lerp, clamp = Ink.clamp, smooth = function (k) { return Ink.smoothstep(clamp(k, 0, 1)); };
  var NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
  var TENS = { 2: 'twenty', 3: 'thirty', 4: 'forty', 5: 'fifty' };
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var PRACTICES = { breath: 'the breath', zazen: 'zazen', metta: 'metta', 'body-scan': 'a body scan', 'open-awareness': 'open awareness' };
  var THEMES = {
    night: { paper: [18, 22, 29], ink: [238, 233, 223], mtn: [206, 214, 226], mtnK: .6, lit: [251, 243, 223], warm: [244, 172, 86], stars: true, day: 0 },
    day: { paper: [243, 241, 235], ink: [44, 36, 30], mtn: [44, 36, 30], mtnK: 1, lit: [255, 252, 244], warm: [222, 146, 58], stars: false, day: 1 }
  };
  // Where the camera stands, and what is on the water, at each part of the page.
  var REST = { tx: 0, tz: 0, seal: 1, corona: 0, pads: 0, dawn: 0, sitter: 1, minute: 0, others: 1 };
  function stop(o) { return Object.assign({}, REST, o); }
  var STOPS = {
    hero: stop({ pitch: 8.5, dist: 3.5, cx: .67, cy: .755, my: .77, t: HERO_AT }),
    home: stop({ pitch: 11.5, dist: 4.7, cx: .64, cy: .8, my: .74, t: 0, seal: 0, pads: 1, sitter: 0, dawn: .12 }),
    bell: stop({ pitch: 34, dist: 3.4, cx: .67, cy: .56, my: .36, t: 0, corona: .5 }),
    dash: stop({ pitch: TOP, dist: 3.35, cx: .67, cy: .5, my: .33, t: 290, corona: 1 }),
    slow: stop({ pitch: TOP, dist: 3.35, cx: .67, cy: .5, my: .33, t: 405, corona: 1 }),
    move: stop({ pitch: TOP, dist: 3.35, cx: .67, cy: .5, my: .33, t: 450, corona: 1 }),
    step: stop({ pitch: TOP, dist: 3.35, cx: .67, cy: .5, my: .33, t: 930, corona: 1 }),
    close: stop({ pitch: TOP, dist: 3.1, cx: .67, cy: .5, my: .33, t: 1200, dawn: .1 }),
    gather: stop({ pitch: 16.5, dist: 5.2, cx: .6, cy: .75, my: .7, t: 1200, pads: 1, dawn: .55 }),
    end: stop({ pitch: 10, dist: 6.4, cx: .7, cy: .56, my: .41, t: 1200, pads: 1, dawn: 1 }),
    choose: stop({ pitch: 15, dist: 3.7, cx: .74, cy: .72, my: .8, seal: 0 }),
    sit: stop({ pitch: TOP, dist: 3.35, cx: .5, cy: .475, my: .46, corona: 1 }),
    after: stop({ pitch: TOP, dist: 3.1, cx: .5, cy: .46, my: .42 }),
    minute: stop({ pitch: TOP, dist: 4.1, cx: .5, cy: .41, my: .41, seal: 0, minute: 1 })
  };
  var KEYS = Object.keys(REST).concat(['pitch', 'dist', 'cx', 'cy']);
  // Where past sits float, the newest first.
  var SPOTS = [[-1.9, .55], [1.95, -.7], [-1.45, -1.9], [1.3, -2.7], [3.6, -2.2], [-3.7, -1.3], [-.3, -3.9], [-2.9, -4.2], [2.7, -5.1], [5.2, -5.0], [.7, -7.0], [-4.9, -6.8], [3.6, -8.4], [-1.8, -8.8]];

  var $ = function (id) { return doc.getElementById(id); };
  var main = doc.querySelector('main'), glCanvas = $('water'), canvas = $('ink'), pen = canvas.getContext('2d'), water = root.Water.make(glCanvas);
  var blocks = Array.prototype.slice.call(doc.querySelectorAll('section > div'));
  var W, H, focal, wide, dpr, stops = [], theme = 'night', season = 'winter', still = false, returning = false;
  var cam = { pitch: 0, dist: 1, cx: 0, cy: 0, tx: 0, tz: 0 }, sin = 0, cos = 1, now = 0, last = 0, wake = 0;
  var rings = [], stir = 0, pointer = null, live = 0, arrived = 0, seen = null, mode = 'page', near = 'hero', glide = { from: null, k: 1, secs: 1 };
  var phase = Ink.moonPhase(new Date()), breath = .5, breathClock = 0, beat = { i: 0, next: 0, last: -9 }, falling = [], lastT;
  var sitRate = 30, heronAfter = 60, idle = 0;

  function colors() { return THEMES[theme]; }
  function hex(h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); }
  function unit(c) { return c.map(function (v) { return v / 255; }); }
  function inkOf(practice) { return hex(SITS.inks[practice][theme]); }
  function words(n) { return n <= 20 ? NUMBERS[n] : n < 60 ? TENS[Math.floor(n / 10)] + (n % 10 ? '-' + NUMBERS[n % 10] : '') : n === 60 ? 'sixty' : String(n); }
  function capital(s) { return s[0].toUpperCase() + s.slice(1); }
  function plural(n, one) { return words(n) + ' ' + one + (n === 1 ? '' : 's'); }
  function indexAt(list, t) { var lo = 0, hi = list.length - 1; while (lo < hi) { var m = (lo + hi + 1) >> 1; if (list[m] <= t) lo = m; else hi = m - 1; } return lo; }
  function say(id, text) { var el = $(id); if (el.textContent !== text) el.textContent = text; }

  // A sit with its beats laid out in time.
  function ready(sit) {
    if (sit.beatAt) return sit;
    var at = 0;
    sit.beatAt = sit.beats.map(function (rr) { return at += rr / 100; });
    sit.breathAt = sit.breath.map(function (b) { return b[0]; });
    return sit;
  }
  var story = ready(SITS.now), fresh = null, subject = story;

  // --- the camera -------------------------------------------------------------

  function project(x, y, z) {
    x -= cam.tx; z -= cam.tz;
    var depth = cam.dist - y * sin - z * cos;
    return { x: cam.cx + focal * x / depth, y: cam.cy - focal * (y * cos - z * sin) / depth, depth: depth };
  }
  function onWater(px, py) {
    var a = (px - cam.cx) / focal, b = (cam.cy - py) / focal, dy = b * cos - sin;
    if (dy > -.004) return null;
    var t = cam.dist * sin / -dy;
    return { x: cam.tx + t * a, z: cam.tz + cam.dist * cos + t * (-cos - b * sin) };
  }
  function moonAt() { return wide ? [.215, .285, .027] : [.27, .27, .036]; }
  function moonPx(moon) {
    var depth = cos - moon[1] * sin;
    return [cam.cx + focal * moon[0] / depth, cam.cy - focal * (moon[1] * cos + sin) / depth];
  }
  function range() { return [-(wide ? .76 : .55) * W / focal - .2, (wide ? .52 : .55) * W / focal + .2]; }
  function paintFar() {
    var wanted = theme;
    root.Water.paintFar(range(), focal, Math.min(dpr, 1.5), colors(), function (picture) {
      if (wanted === theme) { water.far(picture); glCanvas.classList.add('ready'); }
    });
  }
  function layout() {
    W = root.innerWidth; H = root.innerHeight; wide = W >= 820 && W > H; dpr = Math.min(root.devicePixelRatio || 1, 2);
    focal = wide ? Math.min(1.2 * H, .85 * W) : Math.min(.65 * H, 1.23 * W);
    canvas.width = W * dpr; canvas.height = H * dpr;
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (water) { water.resize(W, H, Math.min(dpr, 1.5)); paintFar(); }
    var most = Math.max(0, doc.documentElement.scrollHeight - H);
    stops = Array.prototype.filter.call(doc.querySelectorAll('[data-stop]'), function (el) { return el.offsetParent; }).map(function (el) {
      var box = el.getBoundingClientRect(), name = el.dataset.stop;
      return { name: name, at: clamp(box.top + root.scrollY + box.height / 2 - H / 2, 0, most) };
    });
    if (stops.length) stops[0].at = 0;
  }

  function framed(s) { return Object.assign({}, s, wide ? {} : { cx: .5, cy: s.my }); }
  // What the page's scroll position asks for: a mix of the stops on either side.
  function scrolled() {
    var y = root.scrollY, i = 0;
    while (i < stops.length - 2 && stops[i + 1].at <= y) i++;
    var a = stops[i], b = stops[i + 1], u = clamp((y - a.at) / Math.max(1, b.at - a.at), 0, 1);
    if (still) u = u < .5 ? 0 : 1;
    var from = framed(STOPS[a.name]), to = framed(STOPS[b.name]), k = smooth((u - .12) / .76), out = {};
    KEYS.forEach(function (p) { out[p] = lerp(from[p], to[p], k); });
    near = u < .5 ? a.name : b.name;
    out.t = lerp(a.name === 'hero' ? HERO_AT * smooth(arrived) + live % 400 : from.t, to.t, smooth((u - .05) / .85));
    return out;
  }
  function goal() {
    if (mode === 'page') return scrolled();
    if (mode === 'look') {
      var p = look.pad, at = padAt(p), fit = (wide ? .29 * H : Math.min(.4 * W, .27 * H));
      return stop({ pitch: TOP, dist: p.size * focal / fit, cx: .5, cy: wide ? .38 : .36, tx: at.x, tz: at.z, t: 0, seal: 0, sitter: returning ? 0 : 1, pads: 1, others: 0 });
    }
    return Object.assign(framed(STOPS[mode]), { t: fresh && mode !== 'choose' ? fresh.clock : lastT });
  }
  function enter(next, secs) { glide = { from: Object.assign({}, seen), k: still ? 1 : 0, secs: secs }; mode = next; doc.body.dataset.mode = next; main.inert = next !== 'page'; }
  function view(dt) {
    var g = goal(), v = g;
    if (glide.k < 1) {
      glide.k = Math.min(1, glide.k + dt / glide.secs);
      var k = smooth(glide.k); v = { t: g.t };
      KEYS.forEach(function (p) { v[p] = lerp(glide.from[p], g[p], k); });
      // Sinking onto a distant seal: turn first, then come down, so the shore doesn't sweep past.
      if (mode === 'look') v.pitch = lerp(glide.from.pitch, g.pitch, smooth(glide.k * 1.35));
    }
    seen = v;
    return v;
  }

  // --- rings on the water ----------------------------------------------------

  function ring(x, z, strength, speed, life) {
    if (still) return;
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

  // --- the seal around the stone -----------------------------------------------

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
  function angleOf(sit, n, t) { return sit.startAngle + (t - n * sit.ringSecs) / sit.ringSecs * TAU; }
  function ringOf(sit, t) { return Math.min(sit.radii.length - 1, Math.floor(t / sit.ringSecs)); }
  function drawSeal(sit, t, alpha) {
    if (alpha < .01) return;
    var ink = inkOf(sit.practice), secs = sit.ringSecs, sung = Song.playing() === sit ? Song.moment() : null;
    pen.lineCap = 'round';
    pen.strokeStyle = rgba(ink, .8 * alpha); pen.lineWidth = Math.max(.8, .0068 * focal / cam.dist);
    pen.beginPath(); line(OUTER, sit.startAngle + .07, sit.startAngle + TAU - .07); pen.stroke();
    pen.strokeStyle = rgba(ink, .16 * alpha); pen.lineWidth = 1; pen.beginPath();
    sit.radii.forEach(function (r, n) { if (t > n * secs + 1) line(r, angleOf(sit, n, n * secs), angleOf(sit, n, Math.min(t, (n + 1) * secs))); });
    pen.stroke();
    [[0, 1], [1, 1], [0, 0], [1, 0]].forEach(function (kind) {
      if (sung === null && !kind[1]) return;
      pen.fillStyle = rgba(ink, (kind[0] ? 1 : .72) * alpha * (kind[1] ? 1 : .28)); pen.beginPath();
      sit.marks.forEach(function (m) {
        if (m[4] !== kind[0] || m[1] >= t || (sung === null || m[1] <= sung ? 1 : 0) !== kind[1]) return;
        dash(sit.radii[m[0]], angleOf(sit, m[0], m[1]), angleOf(sit, m[0], Math.max(m[1] + .3, Math.min(m[2], t))), m[3]);
      });
      pen.fill();
    });
    if (sit.settling && t > sit.settling) {
      var n = ringOf(sit, sit.settling), a = angleOf(sit, n, sit.settling), inner = sit.radii[n] - .025, p = sealPoint(inner, a), q = sealPoint(lerp(inner, REACH, smooth((t - sit.settling) / 34)), a);
      pen.strokeStyle = rgba(ink, .85 * alpha); pen.lineWidth = Math.max(1, focal / cam.dist * .0075); pen.beginPath(); pen.moveTo(p.x, p.y); pen.lineTo(q.x, q.y); pen.stroke();
    }
    sit.movements.forEach(function (at) {
      if (t < at) return;
      var m = ringOf(sit, at), d = sealPoint(sit.radii[m] + .02, angleOf(sit, m, at)), size = .0085 * SEAL * focal / d.depth;
      pen.fillStyle = rgba(ink, .9 * alpha); pen.beginPath(); pen.ellipse(d.x, d.y, size, Math.max(.8, size * sin), 0, 0, TAU); pen.fill();
    });
    if (sung !== null) {
      var at = Math.min(sung, sit.secs - 1), o = sealPoint(sit.radii[ringOf(sit, at)], angleOf(sit, ringOf(sit, at), at));
      glow(o.x, o.y, .16 * focal / cam.dist, colors().warm, .75 * alpha);
    }
  }
  function glow(x, y, size, color, alpha) {
    var g = pen.createRadialGradient(x, y, 0, x, y, size);
    g.addColorStop(0, rgba(color, alpha)); g.addColorStop(.3, rgba(color, alpha * .34)); g.addColorStop(1, rgba(color, 0));
    pen.fillStyle = g; pen.beginPath(); pen.arc(x, y, size, 0, TAU); pen.fill();
  }
  // The last 96 beats around the seal, longer where the gap between beats was longer.
  function drawCorona(sit, t, alpha) {
    if (alpha < .01) return;
    var i = indexAt(sit.beatAt, t), recent = sit.beats.slice(Math.max(0, i - 95), i + 1).reverse(), ink = inkOf(sit.practice);
    if (recent.length < 2) return;
    var mean = recent.reduce(function (a, b) { return a + b; }) / recent.length, spread = Math.max.apply(null, recent.map(function (r) { return Math.abs(r - mean); }).concat(2.5));
    var pop = Math.exp(-(now - beat.last) / .3) * .025, base = OUTER + .044 + .02 * breath;
    pen.lineWidth = Math.max(1, focal / cam.dist * .006); pen.lineCap = 'round';
    recent.forEach(function (rr, k) {
      var age = k / 96, a = -Math.PI / 2 + k * TAU / 96, len = .016 + .07 * (.5 + .5 * (rr - mean) / spread) + pop * (1 - age), p = sealPoint(base, a), q = sealPoint(base + len, a);
      pen.strokeStyle = rgba(ink, (.16 + .42 * (1 - age)) * alpha); pen.beginPath(); pen.moveTo(p.x, p.y); pen.lineTo(q.x, q.y); pen.stroke();
    });
  }

  // --- past sits, floating ----------------------------------------------------

  var pads = [];
  function padFor(sit) {
    ready(sit);
    function arc(r, from, to, step) {
      var n = Math.max(1, Math.ceil((to - from) / step)), points = [];
      for (var k = 0; k <= n; k++) { var a = lerp(from, to, k / n); points.push([Math.cos(a) * r / OUTER, Math.sin(a) * r / OUTER]); }
      return points;
    }
    var arcs = sit.radii.map(function (r, n) {
      var marks = sit.marks.filter(function (m) { return m[0] === n; });
      return { width: marks.reduce(function (sum, m) { return sum + m[3]; }, 0) / Math.max(1, marks.length) / OUTER, paths: marks.map(function (m) { return arc(r, angleOf(sit, n, m[1]), angleOf(sit, n, m[2]), .16); }) };
    });
    arcs.push({ width: .011, paths: [arc(OUTER, sit.startAngle + .07, sit.startAngle + TAU - .07, .12)] });
    if (sit.settling) {
      var n = ringOf(sit, sit.settling), a = angleOf(sit, n, sit.settling);
      arcs.push({ width: .011, paths: [[sit.radii[n] - .025, REACH].map(function (r) { return [Math.cos(a) * r / OUTER, Math.sin(a) * r / OUTER]; })] });
    }
    return { sit: sit, arcs: arcs, full: .5 + Math.min(sit.minutes, 45) / 45 * .32 };
  }
  // Every pad has its spot; a new one takes the first and the rest move out one place.
  function settlePads(dt) {
    pads.forEach(function (p, i) {
      var spot = SPOTS[Math.min(i, SPOTS.length - 1)], k = still || p.x === undefined ? 1 : 1 - Math.exp(-dt / 1.5);
      p.x = lerp(p.x === undefined ? spot[0] : p.x, spot[0], k); p.z = lerp(p.z === undefined ? spot[1] : p.z, spot[1], k); p.size = lerp(p.size || p.full, p.full, k);
      p.sway = p.sway === undefined ? i * 1.7 : p.sway;
    });
  }
  function padAt(p) { var d = still ? 0 : now; return { x: p.x + Math.sin(d * .13 + p.sway) * .05, z: p.z + Math.cos(d * .11 + p.sway) * .05 }; }
  function floatPads(v) {
    pads.forEach(function (p, i) {
      p.at = null;
      var shown = look.pad === p ? Math.max(v.pads, 1 - v.others) * (look.open > 0 ? 0 : 1) : v.pads * v.others;
      if (shown < .01) return;
      var c = padAt(p), at = project(c.x, 0, c.z);
      if (at.depth < .5) return;
      var s = focal / at.depth * p.size, tilt = Math.max(.02, sin + (at.y - cam.cy) / focal * cos), ink = inkOf(p.sit.practice);
      var strength = look.pad === p ? shown : clamp(shown * 1.6 - i * .05, 0, 1) * clamp(1.2 - at.depth / 20, .4, 1);
      if (at.x + s < 0 || at.x - s > W || at.y - s > H) return;
      pen.lineCap = 'round'; pen.strokeStyle = rgba(ink, strength.toFixed(3));
      p.arcs.forEach(function (a) {
        pen.lineWidth = Math.max(.7, a.width * s * (.3 + .7 * tilt));
        pen.beginPath();
        a.paths.forEach(function (path) { path.forEach(function (q, k) { var o = project(c.x + q[0] * p.size, 0, c.z + q[1] * p.size); if (k) pen.lineTo(o.x, o.y); else pen.moveTo(o.x, o.y); }); });
        pen.stroke();
      });
      p.at = { x: at.x, y: at.y, rx: s, ry: s * tilt };
    });
  }
  // A real button over each floating seal, so touch, mouse and keyboard all reach it.
  function buildButtons() {
    var box = $('seals');
    box.replaceChildren.apply(box, pads.map(function (p) {
      var b = doc.createElement('button');
      b.type = 'button'; b.setAttribute('aria-label', 'Look into ' + describe(p.sit) + ', ' + dayOf(p.sit));
      b.onclick = function () { openLook(p); };
      b.onmouseenter = b.onfocus = function () { hover = p; };
      b.onmouseleave = b.onblur = function () { if (hover === p) hover = null; };
      p.button = b;
      return b;
    }));
  }
  var hover = null;
  function placeButtons(v) {
    var on = mode === 'page' && v.pads > .6;
    $('seals').hidden = !on;
    if (on) pads.forEach(function (p) {
      if (!p.at || !p.button) { if (p.button) p.button.style.visibility = 'hidden'; return; }
      var w = p.at.rx * 2, h = Math.max(26, p.at.ry * 2);
      p.button.style.cssText = 'width:' + w.toFixed(1) + 'px;height:' + h.toFixed(1) + 'px;transform:translate(' + (p.at.x - w / 2).toFixed(1) + 'px,' + (p.at.y - h / 2).toFixed(1) + 'px)';
    });
    var tag = $('tag'), h = on && hover && hover.at;
    tag.style.opacity = h ? 1 : 0;
    if (h) { say('tag', capital(describe(hover.sit)) + ', ' + dayOf(hover.sit)); tag.style.transform = 'translate(' + clamp(h.x, 150, W - 150) + 'px,' + (h.y - h.ry - 14) + 'px) translate(-50%,-100%)'; }
  }
  function describe(sit) { return plural(sit.minutes, 'minute') + ' of ' + PRACTICES[sit.practice]; }
  function dayOf(sit) { if (sit.justNow) return 'just now'; var d = sit.startedAt.slice(0, 10).split('-'); return MONTHS[d[1] - 1] + ' ' + Number(d[2]); }

  // --- looking into a seal: its rings uncoil into one line of time ----------------

  var look = { pad: null, open: 0 };
  function openLook(p) {
    look = { pad: p, open: 0, wait: still ? 0 : 1.9 };
    var sit = p.sit, moon = Ink.phaseName(Ink.moonPhase(new Date(sit.startedAt)));
    say('look-title', capital(describe(sit)) + '.');
    var moonWords = { 'new moon': 'new', 'full moon': 'full', 'first quarter': 'at first quarter', 'last quarter': 'at last quarter' }[moon] || 'a ' + moon;
    say('look-story', capital(dayOf(sit)) + ', and the moon was ' + moonWords + '. ' + [sit.settling ? 'your heart settled after ' + plural(Math.floor(sit.settling / 60), 'minute') : '', sit.movements.length ? 'you moved ' + (sit.movements.length === 1 ? 'once' : words(sit.movements.length) + ' times') : ''].filter(Boolean).join(', and ').replace(/^(.)(.*)$/, function (_, first, rest) { return first.toUpperCase() + rest + '.'; }));
    say('look-read', '');
    enter('look', 2.3);
    $('look').hidden = false; hearLabel(); $('look-leave').focus({ preventScroll: true });
  }
  function closeLook() {
    Song.stop();
    var p = look.pad;
    $('look').hidden = true; enter('page', 2); look.open = 0;
    setTimeout(function () { if (mode === 'page') look.pad = null; }, still ? 0 : 1900);
    if (p.button) setTimeout(function () { if (mode === 'page') p.button.focus({ preventScroll: true }); }, 2100);
  }
  // The heart in 240 steps: the lowest and highest within about a breath, and an
  // average over several breaths, so the breath's own rhythm can't leave a false wave in it.
  var AVERAGE_SECS = 45;
  function heartOf(sit) {
    var steps = 240, near = Math.max(7, sit.secs / steps / 2), out = [];
    for (var k = 0; k <= steps; k++) {
      var t = k / steps * sit.secs, wideHalf = Math.max(near, Math.min(AVERAGE_SECS, Math.max(30, t), Math.max(30, sit.secs - t))), sum = 0, weight = 0, low = 999, high = 0;
      for (var i = Math.max(1, indexAt(sit.beatAt, t - wideHalf)); i < sit.beats.length - 1 && sit.beatAt[i] < t + wideHalf; i++) {
        var bpm = 12000 / (sit.beats[i] + sit.beats[i + 1]), off = Math.abs(sit.beatAt[i] - t), w = .5 + .5 * Math.cos(Math.PI * Math.min(1, off / wideHalf));
        sum += bpm * w; weight += w;
        if (off <= near) { low = Math.min(low, bpm); high = Math.max(high, bpm); }
      }
      out.push(weight && high ? { mean: sum / weight, low: low, high: high } : out[out.length - 1] || { mean: 60, low: 60, high: 60 });
    }
    return out;
  }
  function strip() { var side = wide ? .11 * W : 24; return { left: side, right: W - side, heart: [wide ? .17 * H : .16 * H, wide ? .44 * H : .38 * H], breath: wide ? .54 * H : .46 * H }; }
  function drawLook(dt) {
    if (!look.pad || mode !== 'look') return;
    look.wait -= dt;
    if (look.wait > 0) return;
    look.open = still ? 1 : Math.min(1, look.open + dt / 2.6);
    var sit = look.pad.sit, ink = inkOf(sit.practice), c = padAt(look.pad), size = look.pad.size / OUTER, box = strip(), T = sit.secs, sung = Song.moment();
    var X = function (t) { return lerp(box.left, box.right, t / T); };
    // Each moment leaves the ring in turn, the first minute first.
    function point(n, t, off) {
      var k = smooth((look.open * 1.7 - t / T * .7)), a = angleOf(sit, n, t), r = (sit.radii[n] + off) * size, o = project(c.x + Math.cos(a) * r, 0, c.z + Math.sin(a) * r);
      return { x: lerp(o.x, X(t), k), y: lerp(o.y, box.breath - off * 900, k), k: k };
    }
    var outer = 1 - smooth(look.open * 2.4);
    if (outer > .01) { pen.strokeStyle = rgba(ink, .8 * outer); pen.lineWidth = 2; pen.beginPath(); for (var i = 0; i <= 80; i++) { var a = lerp(sit.startAngle + .07, sit.startAngle + TAU - .07, i / 80), o = project(c.x + Math.cos(a) * look.pad.size, 0, c.z + Math.sin(a) * look.pad.size); if (i) pen.lineTo(o.x, o.y); else pen.moveTo(o.x, o.y); } pen.stroke(); }
    var px = focal / cam.dist * size;
    var apart = (box.right - box.left) / Math.max(1, sit.marks.length);
    sit.marks.forEach(function (m) {
      var steps = Math.max(1, Math.ceil((m[2] - m[1]) / sit.ringSecs * 40)), p0 = point(m[0], m[1], 0);
      pen.strokeStyle = rgba(ink, (m[4] ? 1 : .6) * (sung === null || m[1] <= sung ? 1 : .3)); pen.lineWidth = Math.max(1, lerp(m[3] * px, Math.min(11, m[3] * 640), p0.k)); pen.lineCap = p0.k > .6 && apart < 14 ? 'butt' : 'round';
      pen.beginPath(); pen.moveTo(p0.x, p0.y);
      for (var j = 1; j <= steps; j++) { var p = point(m[0], lerp(m[1], m[2], j / steps), 0); pen.lineTo(p.x, p.y); }
      pen.stroke();
    });
    sit.movements.forEach(function (t) { var p = point(ringOf(sit, t), t, .02); pen.fillStyle = rgba(ink, .95); pen.beginPath(); pen.arc(p.x, p.y, 4.5, 0, TAU); pen.fill(); });
    // The heart is written once the rings have opened: its average, inside a band
    // as wide as each breath swayed it.
    var drawn = smooth((look.open - .42) / .58), curve = look.curve || (look.curve = heartOf(sit)), last1 = curve.length - 1, shown1 = Math.floor(drawn * last1);
    var low = Math.min.apply(null, curve.map(function (h) { return h.low; })), high = Math.max.apply(null, curve.map(function (h) { return h.high; }));
    var Y = function (b) { return lerp(box.heart[1], box.heart[0], (b - low) / Math.max(8, high - low)); }, meanAt = function (t) { return curve[clamp(Math.round(t / T * last1), 0, last1)].mean; };
    if (shown1 > 0) {
      pen.fillStyle = rgba(ink, .24); pen.beginPath();
      for (var u = 0; u <= shown1; u++) pen.lineTo(X(u / last1 * T), Y(curve[u].high));
      for (var d = shown1; d >= 0; d--) pen.lineTo(X(d / last1 * T), Y(curve[d].low));
      pen.closePath(); pen.fill();
      pen.strokeStyle = rgba(ink, .95); pen.lineWidth = 2; pen.lineJoin = 'round'; pen.beginPath();
      for (var w = 0; w <= shown1; w++) pen.lineTo(X(w / last1 * T), Y(curve[w].mean));
      pen.stroke();
      if (sit.settling) { var x = X(sit.settling), y = Y(meanAt(sit.settling)), show = smooth((drawn - sit.settling / T) * 5); pen.strokeStyle = 'rgba(' + (colors().day ? '181,68,46' : '222,104,78') + ',' + (.95 * show) + ')'; pen.lineWidth = 2.5; pen.beginPath(); pen.moveTo(x, y - 17); pen.lineTo(x, y + 17); pen.stroke(); }
    }
    var t = sung !== null ? sung : pointer && look.open === 1 && pointer.y < box.breath + 60 && pointer.x >= box.left && pointer.x <= box.right ? (pointer.x - box.left) / (box.right - box.left) * T : null;
    if (t !== null && look.open === 1) {
      pen.strokeStyle = rgba(colors().ink, .3); pen.lineWidth = 1; pen.beginPath(); pen.moveTo(X(t), box.heart[0] - 14); pen.lineTo(X(t), box.breath + 18); pen.stroke();
      glow(X(t), Y(meanAt(t)), 26, colors().warm, .8);
      say('look-read', (t < 60 ? 'The first minute' : capital(plural(Math.floor(t / 60), 'minute')) + ' in') + ', ' + Math.round(meanAt(t)) + ' beats a minute');
    } else say('look-read', look.open === 1 ? 'Your heart above, in a band as wide as each breath swayed it. Your breath is beneath' + (sit.settling ? ', and the red mark is where you settled.' : '.') : '');
  }
  function hear(sit) { if (Song.playing()) Song.stop(); else Song.play(sit, hearLabel); hearLabel(); }
  function hearLabel() { ['look-hear', 'page-hear'].forEach(function (id) { $(id).textContent = Song.playing() ? 'Stop' : 'Hear this sit'; }); }

  // --- a sit, in one unbroken shot --------------------------------------------------

  function choose() { enter('choose', 1.5); $('choose').hidden = false; $('choose').focus({ preventScroll: true }); }
  function leaveChoose() { $('choose').hidden = true; enter('page', 1.3); doc.querySelector('[data-begin]').focus({ preventScroll: true }); }
  function localISO(d) { var p = function (n) { return String(n).padStart(2, '0'); }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()); }
  function beginSit(practice, minutes, dark) {
    fresh = Object.assign({}, story, { practice: practice, startedAt: localISO(new Date()), startAngle: hourAngle(new Date()), clock: 0, wait: still ? .2 : 3.4, until: (minutes || 20) * 60, dark: dark, over: false, justNow: true });
    $('choose').hidden = true; $('sit').hidden = false;
    say('sit-line', capital(PRACTICES[practice]) + ', ' + (minutes ? plural(minutes, 'minute') : 'as long as it takes') + '.');
    doc.body.classList.remove('settled', 'finished');
    enter('sit', 3.2);
    $('sit').focus({ preventScroll: true });
  }
  function sitOn(dt) {
    if (!fresh || (mode !== 'sit' && mode !== 'after')) return;
    if (fresh.wait > 0) { fresh.wait -= dt; if (fresh.wait <= 0) { ring(0, 0, 1.5, .55, 5); bell(); doc.body.classList.add('settled'); } return; }
    if (mode === 'sit') {
      var was = fresh.clock; fresh.clock = Math.min(fresh.until, was + dt * sitRate);
      story.movements.forEach(function (m) { if (was < m && fresh.clock >= m) { stir = Math.min(1, stir + .35); ring(.2, .2, 1.1, .6, 3); } });
      if (fresh.clock >= fresh.until) endSit();
    } else if ((fresh.rest -= dt) <= 0) goHome();
  }
  function endSit() {
    if (mode !== 'sit' || fresh.over) return;
    fresh.over = true; fresh.rest = still ? 1.5 : 5.2; fresh.secs = Math.max(30, fresh.clock); fresh.wait = 0;
    ring(0, 0, 1.5, .55, 5); bell();
    fresh.minutes = Math.max(1, Math.round(fresh.secs / 60));
    fresh.radii = story.radii.slice(0, Math.max(1, Math.ceil((fresh.secs - 1) / story.ringSecs)));
    fresh.marks = story.marks.filter(function (m) { return m[1] < fresh.secs; }).map(function (m) { return [m[0], m[1], Math.min(m[2], fresh.secs), m[3], m[4]]; });
    fresh.breath = story.breath.filter(function (b) { return b[0] < fresh.secs; }); fresh.breathAt = fresh.breath.map(function (b) { return b[0]; });
    var n = indexAt(story.beatAt, fresh.secs) + 1; fresh.beats = story.beats.slice(0, n); fresh.beatAt = story.beatAt.slice(0, n);
    fresh.movements = story.movements.filter(function (m) { return m < fresh.secs; }); fresh.settling = story.settling < fresh.secs ? story.settling : null;
    say('sit-line', capital(describe(fresh)) + '.');
    doc.body.classList.add('finished');
    enter('after', 1.8);
  }
  function goHome() {
    var pad = padFor(fresh);
    pad.x = 0; pad.z = 0; pad.size = OUTER * SEAL; pad.sway = 0;
    pads.unshift(pad); pads = pads.slice(0, SPOTS.length); buildButtons();
    setReturning(true);
    root.scrollTo({ top: 0, behavior: 'instant' }); layout();
    seen.seal = 0; enter('page', 4.2);
    $('sit').hidden = true; doc.body.classList.remove('settled', 'finished');
    doc.body.classList.add('rising');
    setTimeout(function () { doc.body.classList.remove('rising'); if (mode === 'page') doc.querySelector('.home [data-begin]').focus({ preventScroll: true }); }, still ? 0 : 3300);
  }
  function setReturning(on) {
    returning = on; doc.body.classList.toggle('returning', on);
    var newest = pads[0].sit;
    say('home-line', capital(plural(pads.length, 'sit')) + ' on the lake. The latest is ' + describe(newest) + ', ' + (newest.justNow ? 'just now.' : 'on ' + dayOf(newest) + '.'));
    layout();
  }

  // --- the pilgrim walks in ------------------------------------------------------------

  var STEPS = [[-4.6, 1.15], [-3.95, 1.0], [-3.3, .95], [-2.7, .78], [-2.1, .7], [-1.55, .5], [-1.02, .36], [-.5, .16], [-.02, .05]], STEP = .74;
  var walk = null, walkerPicture = null;
  function arrive() { walk = still ? null : { t: -1.2, stepped: -1 }; }
  function drawWalk(dt) {
    if (!walk) return 1;
    walk.t += dt;
    var total = (STEPS.length - 1) * STEP, u = clamp(walk.t / STEP, 0, STEPS.length - 1), i = Math.min(STEPS.length - 2, Math.floor(u)), k = smooth((u - i) * 1.25);
    if (mode !== 'page' || near !== 'hero') walk.t = Math.max(walk.t, total + 2);
    if (i !== walk.stepped && walk.t > 0) { walk.stepped = i; ring(STEPS[i][0], STEPS[i][1], .7, .5, 2.6); }
    // Stones rise just ahead of each step, and slip under once they've been walked.
    STEPS.slice(0, -2).forEach(function (s, n) {
      var up = smooth((u - n + 3) / 1.6) * (1 - smooth((u - n - 1.4) / 1.8)) * (walk.t > total ? 1 - smooth((walk.t - total) / 1.5) : 1);
      if (up > .02) { var p = project(s[0], 0, s[1]); Draw.slab(pen, p.x, p.y, focal / p.depth, face(), .21, .15, .035 * up, n + 2, up); }
    });
    var x = lerp(STEPS[i][0], STEPS[i + 1][0], k), z = lerp(STEPS[i][1], STEPS[i + 1][1], k), o = project(x, .03 + .02 * smooth(u - STEPS.length + 2), z), gone = clamp((walk.t - total - .3) / .85, 0, 1);
    if (gone < 1 && walkerPicture.complete) {
      Draw.walker(pen, walkerPicture, focal / o.depth, o.x, o.y, u, 1 - smooth(gone * 1.7 - .7), smooth(gone * 1.25));
      glow(o.x + .11 * focal / o.depth, o.y - .17 * focal / o.depth, .34 * focal / o.depth, colors().warm, .3 * (1 - gone));
    }
    if (walk.t > total + 1.9) { walk = null; arrived = 0; live = 0; return 1; }
    return smooth(gone * 1.5 - .3);
  }

  // --- the heron --------------------------------------------------------------------------

  var heron = null, PERCH = [-1.42, -.62];
  function stirred() { idle = 0; if (heron && heron.leaving === undefined && heron.t > 1) heron.leaving = heron.t; }
  function flight(from, a, b, to, k) { var m = 1 - k; return [0, 1, 2].map(function (i) { return m * m * m * from[i] + 3 * m * m * k * a[i] + 3 * m * k * k * b[i] + k * k * k * to[i]; }); }
  function drawHeron(dt, v) {
    var may = mode === 'page' && v.pitch < 20 && !walk;
    idle += dt;
    if (!heron && may && idle > heronAfter) heron = { t: 0 };
    if (!heron) return;
    if (!may && heron.leaving === undefined) heron.leaving = heron.t;
    heron.t += dt;
    var perch = wide ? PERCH : [-.95, -.9], home = [perch[0], 0, perch[1]], inFor = still ? .01 : 6.2, look1 = face();
    if (heron.leaving !== undefined) {
      var out = heron.t - heron.leaving, k = out / 5;
      if (k >= 1 || still) { heron = null; idle = 0; return; }
      if (heron.leaving < inFor) { drawFlying(flight(heron.where, [heron.where[0] - 1, heron.where[1] + .5, heron.where[2]], [-4, 2, -3], [-7, 3, -4], k), 1, heron.t * 8.5, 0); return; }
      if (out < .02) { ring(home[0], home[2], .9, .55, 3); }
      drawFlying(flight([home[0], .27, home[2]], [home[0] - .5, .75, home[2] - .1], [-3.2, 1.6, -2.2], [-7.5, 3, -4], Math.pow(k, 1.25)), 1, out * 10, .75 * (1 - smooth(out / 1.1)));
      return;
    }
    if (heron.t < inFor) {
      var f = 1 - Math.pow(1 - heron.t / inFor, 1.45), near1 = smooth((heron.t - inFor + 1.7) / 1.5);
      heron.where = flight([5.4, 2.7, -4.6], [2.4, 2.35, -3.6], [.2, 1.25, -1.5], [home[0], .3, home[2]], f);
      drawFlying(heron.where, 1 - smooth((heron.t - inFor + .4) / .4), heron.t * (heron.t % 3.4 > 2.2 && near1 < .1 ? 2 : 7.4), near1);
      if (heron.t > inFor - .4) stand(smooth((heron.t - inFor + .4) / .4), .2);
      return;
    }
    if (!heron.landed) { heron.landed = true; ring(home[0], home[2], 1, .55, 3.4); }
    stand(1, smooth((heron.t - inFor) / 2.4));
    function stand(alpha, tall) {
      var p = project(home[0], 0, home[2]), s = .56 * focal / p.depth, t = heron.t, turn = Math.sin(t * .21) > .55 ? -1 : 1, ease = tall * (.84 + .16 * Math.sin(t * .33));
      [[1, .2 * cos], [-1, 1]].forEach(function (m) { pen.save(); pen.translate(p.x, p.y); pen.scale(s, s * m[0]); pen.globalAlpha = alpha * m[1]; Draw.standing(pen, look1, ease, turn, Math.sin(t * .6)); pen.restore(); });
    }
    function drawFlying(at, alpha, flap, upright) {
      var p = project(at[0], at[1], at[2]), s = .56 * focal / Math.max(.6, p.depth);
      pen.save(); pen.translate(p.x, p.y); pen.scale(s, -s); pen.globalAlpha = clamp(alpha, 0, 1); Draw.flying(pen, look1, flap, upright); pen.restore();
    }
  }

  // --- the stone and whoever is on it ----------------------------------------------------

  function face() { return { colors: colors(), sin: sin, cos: cos, breath: breath }; }
  var twin = doc.createElement('canvas'), twinPen = twin.getContext('2d'), layer = doc.createElement('canvas'), layerPen = layer.getContext('2d');
  function people(g, s, ox, oy, who, lit) {
    var lamp = Draw.place(g, s, ox, oy, face(), 1 - who, lit);
    if (who > .99) Draw.sitter(g, s, ox, oy, face());
    else if (who > .01) {
      var w = Math.ceil(s * 1.2), h = Math.ceil(s * 1.1);
      layer.width = w * dpr; layer.height = h * dpr; layerPen.setTransform(dpr, 0, 0, dpr, 0, 0);
      Draw.sitter(layerPen, s, w / 2, h * .62, face());
      g.globalAlpha = who; g.drawImage(layer, ox - w / 2, oy - h * .62, w, h); g.globalAlpha = 1;
    }
    return lamp;
  }
  var seat = 0;
  function drawStone(who, lit) {
    var o = project(0, 0, 0);
    if (o.depth < .4) return;
    var s = focal / o.depth, c = colors(), mirror = Math.pow(cos, 3) * .34;
    if (o.x < -s || o.x > W + s || o.y > H + s) return;
    if (mirror > .02) {
      var w = Math.ceil(s * 1.2), h = Math.ceil(s * .66);
      if (twin.width !== w || twin.height !== h) { twin.width = w; twin.height = h; }
      twinPen.setTransform(1, 0, 0, 1, 0, 0); twinPen.clearRect(0, 0, w, h);
      people(twinPen, s, w / 2, h - s * .1, who, lit);
      pen.save();
      var waterline = o.y + .34 * s * sin, slice = 2, foot = h - s * .1;
      for (var y = 0; y < foot; y += slice) {
        var z = .34 + y / (s * Math.max(sin, .12)), shift = shiftAt(z, 0, z) * s * 1.4 + Math.sin(y * .22 + now * 1.6) * (.4 + stir * 7) * (y / foot);
        pen.globalAlpha = mirror * (1 - y / foot * .75);
        pen.drawImage(twin, 0, foot - y - slice, w, slice, o.x - w / 2 + shift, waterline + y, w, slice);
      }
      pen.restore();
    }
    var lamp = people(pen, s, o.x, o.y, who, lit);
    if (lit > .01) { pen.globalAlpha = .82 + .18 * breath; glow(lamp.x, lamp.y, s * .52, c.warm, (c.day ? .2 : .4) * lit); pen.globalAlpha = 1; }
  }

  // --- the season -------------------------------------------------------------

  function scatter() {
    var random = Ink.seeded('fall-' + season), count = { winter: 46, spring: 22, summer: 16, autumn: 16 }[season];
    falling = [];
    for (var i = 0; i < count; i++) falling.push({ x: (random() - .5) * 7, z: 1.6 - random() * 6.5, y: random() * 2.6, v: .12 + random() * .14, sway: random() * TAU, size: .006 + Math.pow(random(), 2) * .011, landed: -9, hue: i % 4 });
  }
  function drawSeason(dt, alpha) {
    if (still || alpha < .02) return;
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
        pen.strokeStyle = rgba(color, .3 * (1 - k) * alpha); pen.lineWidth = 1; pen.beginPath(); pen.ellipse(p.x, p.y, r, Math.max(.4, r * sin), 0, 0, TAU); pen.stroke();
        if (age + dt >= 1.4) { f.y = 2.6; f.x = (Math.random() - .5) * 7; }
        return;
      }
      var size = Math.min(7, f.size * focal / p.depth), lit = season === 'summer' ? Math.pow(.5 + .5 * Math.sin(now * .9 + f.sway * 3), 3) : 1;
      pen.fillStyle = rgba(color, (season === 'winter' ? .7 : .8) * lit * alpha * clamp((2.6 - f.y) * 3, 0, 1) * clamp((p.depth - .35) * 1.2, 0, 1));
      pen.beginPath();
      if (season === 'winter') pen.arc(p.x, p.y, size * .8, 0, TAU);
      else if (season === 'summer') pen.arc(p.x, p.y, Math.max(1.2, size * .6), 0, TAU);
      else pen.ellipse(p.x, p.y, size * 1.3, size * .6 * (.4 + .6 * Math.abs(Math.sin(now * .8 + f.sway))), now * .4 + f.sway, 0, TAU);
      pen.fill();
    });
  }

  // --- one minute without a strap ----------------------------------------------

  var minute = { began: null, holds: [], holding: false, light: 0, length: 60, done: false, startAngle: 0 };
  function hourAngle(d) { return ((d.getHours() % 12) + d.getMinutes() / 60) / 12 * TAU - Math.PI / 2; }
  function drawMinute(dt, alpha) {
    if (alpha < .01) return;
    var ink = inkOf('breath'), at = minute.began === null ? 0 : Math.min(minute.length, wake - minute.began), r = .392, o = project(0, 0, 0), s = focal / cam.dist;
    minute.light += ((minute.holding ? 1 : 0) - minute.light) * (1 - Math.exp(-dt / (minute.holding ? 1.5 : 1.9)));
    var size = s * (.55 + .75 * minute.light), g = pen.createRadialGradient(o.x, o.y, 0, o.x, o.y, size);
    g.addColorStop(0, rgba(ink, .2 * alpha)); g.addColorStop(.72, rgba(ink, .1 * alpha)); g.addColorStop(1, rgba(ink, 0));
    pen.fillStyle = g; pen.beginPath(); pen.arc(o.x, o.y, size, 0, TAU); pen.fill();
    pen.lineCap = 'round'; pen.strokeStyle = rgba(ink, .7 * alpha); pen.lineWidth = 1.6;
    pen.beginPath(); line(OUTER, minute.startAngle + .07, minute.startAngle + TAU - .07); pen.stroke();
    var angle = function (t) { return minute.startAngle + .07 + t / minute.length * (TAU - .14); };
    if (at > 0) { pen.strokeStyle = rgba(ink, .2 * alpha); pen.lineWidth = 1; pen.beginPath(); line(r, angle(0), angle(at)); pen.stroke(); }
    pen.fillStyle = rgba(ink, alpha); pen.beginPath();
    minute.holds.forEach(function (h) { dash(r, angle(h[0]), angle(Math.max(h[0] + minute.length * .006, h[1] === null ? at : h[1])), .0145); });
    pen.fill();
    if (mode === 'minute' && minute.began !== null && at >= minute.length && !minute.done) finishMinute();
  }
  function hold() {
    if (mode !== 'minute' || minute.done || minute.holding) return;
    if (minute.began === null) { minute.began = wake; ring(0, 0, 1.2, .5, 5); bell(); say('minute-ask', ''); say('minute-more', ''); }
    minute.holding = true; minute.holds.push([wake - minute.began, null]);
  }
  function release() {
    if (!minute.holding) return;
    minute.holding = false; minute.holds[minute.holds.length - 1][1] = Math.min(minute.length, wake - minute.began);
  }
  function finishMinute() {
    release(); minute.done = true; ring(0, 0, 1.4, .5, 5); bell();
    say('minute-ask', 'One minute, ' + plural(minute.holds.length, 'breath') + '.');
    say('minute-more', 'With a strap, pulse writes a ring like this every five minutes, and your heart is in it too.');
    doc.body.classList.add('minute-done');
  }
  function startMinute() {
    Object.assign(minute, { began: null, holds: [], holding: false, light: 0, done: false, startAngle: hourAngle(new Date()) });
    doc.body.classList.remove('minute-done');
    say('minute-ask', 'Hold anywhere as you breathe in, and let go as you breathe out.');
    say('minute-more', 'The minute starts with your first breath.');
    if (mode !== 'minute') enter('minute', 1.7);
    $('minute').hidden = false; $('minute-leave').focus({ preventScroll: true });
  }
  function leaveMinute() { release(); $('minute').hidden = true; doc.body.classList.remove('minute-done'); enter('page', 1.7); $('minute-open').focus({ preventScroll: true }); }

  // --- every frame ---------------------------------------------------------------

  var audio = null, sound = false;
  function bell() { if (sound && audio) Song.bowl(audio, audio.destination, audio.currentTime, .25); }
  function place(id, x, y, alpha) { var el = $(id); el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translateX(-50%)'; el.style.opacity = alpha.toFixed(2); }
  function beats(sit, t, dt, who) {
    if (still) return;
    if (who < .6) { breath = .5 + .5 * Math.sin(now * .55); return; }
    if (Math.abs(sit.beatAt[beat.i] - t) > 12) beat.i = indexAt(sit.beatAt, t);
    if (now >= beat.next) {
      if (mode !== 'minute' && mode !== 'look') { ring(0, 0, .85, .5, 5.5); beat.last = now; }
      beat.i = (beat.i + 1) % sit.beats.length; beat.next = now + sit.beats[beat.i] / 100;
    }
    breathClock += dt;
    if (Math.abs(breathClock - t) > 20) breathClock = t;
    var i = indexAt(sit.breathAt, breathClock), b = sit.breath[i], next = sit.breath[i + 1], into = breathClock - b[0];
    breath = into < b[1] ? .5 - .5 * Math.cos(Math.PI * into / b[1]) : next ? .5 + .5 * Math.cos(Math.PI * clamp((into - b[1]) / (next[0] - b[0] - b[1]), 0, 1)) : 0;
  }
  // Bells and the fidget, as the story's scroll passes them.
  function cross(t) {
    var was = lastT;
    lastT = t;
    if (was === undefined || mode !== 'page' || returning || still || arrived < 1) return;
    if (was > 8 && t <= 8 || was < 1192 && t >= 1192) { ring(0, 0, 1.5, .55, 5); bell(); }
    if (was < story.movements[0] && t >= story.movements[0]) { stir = Math.min(1, stir + .35); ring(.2, .2, 1.1, .6, 3); ring(-.15, .1, .8, .7, 3); }
  }
  // Story text dissolves before it reaches the logo.
  function fadeUnderLogo() {
    blocks.forEach(function (b) {
      var top = b.getBoundingClientRect().top, mask = top < 108 ? 'linear-gradient(transparent ' + (72 - top).toFixed(0) + 'px, #000 ' + (108 - top).toFixed(0) + 'px)' : '';
      if (b.dataset.mask !== mask) { b.dataset.mask = mask; b.style.webkitMaskImage = b.style.maskImage = mask; }
    });
  }
  function frame(ms) {
    var dt = Math.min(.05, (ms - last) / 1000 || .016); last = ms; wake += dt;
    if (!still) { now += dt; live += dt; }
    arrived = still ? 1 : Math.min(1, arrived + (walk ? 0 : dt / 4.2));
    stir *= Math.exp(-dt / 1.3);
    sitOn(dt); settlePads(dt);
    var v = view(dt), c = colors(), moon = moonAt(), r = range();
    cam.pitch = v.pitch * Math.PI / 180; cam.dist = v.dist; cam.cx = v.cx * W; cam.cy = v.cy * H; cam.tx = v.tx; cam.tz = v.tz;
    sin = Math.sin(cam.pitch); cos = Math.cos(cam.pitch);
    subject = fresh && (mode === 'sit' || mode === 'after') ? fresh : story;
    var who = v.sitter * (walk ? 0 : 1), lamp = walk ? seat : 1;
    beats(subject, v.t, dt, who); if (mode === 'page') cross(v.t); moveRings();
    if (water) water.draw(
      { uTime: now, uStir: still ? 0 : stir, uBreath: breath, uDawn: v.dawn, uDay: c.day, uMtnK: c.mtnK, uPhase: phase, uLamp: (c.day ? .55 : 1) * lamp },
      { uCenter: [cam.cx, cam.cy], uTarget: [cam.tx, cam.tz], uMoonPx: moonPx(moon), uCam: [cam.pitch, cam.dist, focal], uPaper: unit(c.paper), uMtn: unit(c.mtn), uInk: unit(c.ink), uLit: unit(c.lit), uWarm: unit(c.warm), uMoon: moon, uPano: [r[0], r[1], root.Water.PANO_TOP] }, rings);
    pen.clearRect(0, 0, W, H);
    floatPads(v);
    if (!walk) { drawSeal(subject, v.t, v.seal); drawCorona(subject, v.t, v.corona); }
    drawMinute(dt, v.minute);
    drawHeron(dt, v);
    if (walk) { drawStone(seat, lamp); seat = drawWalk(dt); } else { drawStone(v.sitter, 1); seat = 0; }
    drawSeason(dt, v.others);
    darkroom(dt);
    drawLook(dt);
    captions(v, moon); placeButtons(v); fadeUnderLogo();
    doc.body.classList.toggle('quiet', mode === 'sit' && idle > 3.5);
    if (Song.playing() === story && (mode !== 'page' || near !== 'close')) Song.stop();
    root.requestAnimationFrame(frame);
  }
  var shade = 0;
  function darkroom(dt) {
    var want = fresh && fresh.dark && mode === 'sit' && fresh.wait <= 0 ? 1 : 0;
    shade += (want - shade) * (1 - Math.exp(-dt / (want ? 1.2 : 2.4)));
    if (shade < .005) return;
    pen.fillStyle = rgba([7, 9, 12], shade); pen.fillRect(0, 0, W, H);
    glow(cam.cx, cam.cy, 9 + 4 * breath, [232, 225, 213], .5 * shade);
  }
  function captions(v, moon) {
    var up = moonPx(moon), low = clamp((24 - v.pitch) / 8, 0, 1);
    place('moon-caption', up[0], up[1] + moon[2] * focal + 16, mode === 'page' && (near === 'hero' || near === 'home') && glide.k === 1 ? low : 0);
    var inStory = mode === 'page' && ['dash', 'slow', 'move', 'step', 'close'].indexOf(near) >= 0, sung = Song.playing() === story ? Song.moment() : null, t = sung === null ? v.t : sung, mins = Math.round(t / 60);
    say('clock', mins < 1 ? 'the first breath' : t >= 1199 ? 'twenty minutes' : plural(mins, 'minute') + ' in');
    place('clock', cam.cx, Math.min(H - 34, cam.cy + (near === 'close' ? 1.12 : 1.36) * focal / cam.dist), inStory ? .72 : 0);
  }

  // --- hands ------------------------------------------------------------------------

  var lastDrop = { x: -999, y: -999, at: 0 };
  root.addEventListener('pointermove', function (e) {
    var from = pointer; pointer = { x: e.clientX, y: e.clientY };
    if (from && Math.hypot(pointer.x - from.x, pointer.y - from.y) < 1.5) return;
    stirred();
    if (still || !from || mode !== 'page' && mode !== 'choose') return;
    var p = onWater(pointer.x, pointer.y);
    if (!p) return;
    stir = Math.min(1, stir + Math.hypot(pointer.x - from.x, pointer.y - from.y) / 1100);
    if (Math.hypot(pointer.x - lastDrop.x, pointer.y - lastDrop.y) > 70 && now - lastDrop.at > .12) {
      if (Math.hypot(p.x, p.z) < 9) ring(p.x, p.z, .5, .6, 2.2);
      lastDrop = { x: pointer.x, y: pointer.y, at: now };
    }
  }, { passive: true });
  root.addEventListener('pointerdown', function (e) {
    stirred();
    if (mode === 'minute') { if (!e.target.closest('button')) hold(); return; }
    pointer = { x: e.clientX, y: e.clientY };
    if (mode !== 'page' || e.target.closest('a, button, select, details')) return;
    var p = onWater(e.clientX, e.clientY);
    if (p) ring(p.x, p.z, 1, .6, 3.5);
  });
  root.addEventListener('scroll', stirred, { passive: true });
  ['pointerup', 'pointercancel', 'blur'].forEach(function (n) { root.addEventListener(n, release); });
  root.addEventListener('keydown', function (e) {
    stirred();
    if (e.key === 'Escape') { ({ minute: leaveMinute, look: closeLook, choose: leaveChoose, sit: endSit }[mode] || function () {})(); return; }
    if (mode === 'minute' && e.key === ' ' && !minute.done) { e.preventDefault(); if (!e.repeat) hold(); }
  });
  root.addEventListener('keyup', function (e) { if (e.key === ' ' && mode === 'minute' && !minute.done) { e.preventDefault(); release(); } });
  doc.addEventListener('contextmenu', function (e) { if (mode === 'minute') e.preventDefault(); });

  root.Lake = {
    theme: function (name) { theme = name; doc.documentElement.dataset.theme = name; walkerPicture = Draw.walkerPicture(colors()); if (water && W) paintFar(); },
    season: function (name) { season = name; scatter(); },
    still: function (on) { still = on; doc.documentElement.classList.toggle('still', on); if (on) { rings = []; breath = .5; walk = null; } },
    returning: function (on) { setReturning(on); root.scrollTo({ top: 0, behavior: 'instant' }); if (seen) enter('page', 1.6); },
    minuteLength: function (secs) { minute.length = secs; }, heronAfter: function (secs) { heronAfter = secs; idle = 0; }, sitRate: function (rate) { sitRate = rate; },
    sound: function (on) { sound = on; if (on) { audio = audio || new AudioContext(); audio.resume(); bell(); } },
    choose: choose, leaveChoose: leaveChoose, beginSit: beginSit, endSit: endSit, startMinute: startMinute, leaveMinute: leaveMinute, closeLook: closeLook, arrive: arrive,
    heartOf: heartOf, hearStory: function () { hear(story); }, hearLook: function () { hear(look.pad.sit); },
    state: function () { return { mode: mode, near: near, pads: pads.length, heron: heron && { t: heron.t, landed: !!heron.landed, leaving: heron.leaving }, idle: idle, open: look.open, clock: fresh && fresh.clock, walking: !!walk, sung: Song.moment() }; },
    start: function () {
      pads = SITS.past.map(padFor); settlePads(0); buildButtons();
      say('moon-caption', 'Tonight, ' + Ink.phaseName(phase));
      scatter(); setReturning(returning);
      root.addEventListener('resize', layout);
      new ResizeObserver(layout).observe(main);
      root.requestAnimationFrame(frame);
    }
  };
})(window);
