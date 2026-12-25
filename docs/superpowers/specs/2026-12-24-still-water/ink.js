// Ink techniques from pilgrim-podcast (js/ink.js, js/astro.js), trimmed to what the lake needs.
// IKI is the outline of 息 from Noto Serif JP Bold (OFL), scaled to a 100-unit square.
(function (root) {
  'use strict';
  var IKI = 'M17.9 13.2V7.8L31.3 13.2H77.7V16.3H30.5V61.5Q30.5 62.2 28.9 63.1Q27.4 64.1 24.9 64.9Q22.5 65.6 19.9 65.6H17.9ZM22.9 41.5H76.4V44.7H22.9ZM22.9 27.2H76.4V30.3H22.9ZM22.9 56H76.4V59.1H22.9ZM70.2 13.2H69.1L75.1 6.7L87.3 16.1Q86.9 16.8 85.8 17.4Q84.6 18.1 83 18.4V62.1Q82.9 62.5 81.1 63.3Q79.3 64.1 76.9 64.8Q74.5 65.4 72.2 65.4H70.2ZM43.7 0 63.1 3.1Q62.8 4.5 61.6 5.2Q60.4 5.9 58.7 6Q57.1 7.3 54.9 9Q52.7 10.7 50.5 12.2Q48.3 13.8 46.7 15H41.3Q41.8 12.1 42.5 7.7Q43.2 3.4 43.7 0ZM42.1 62.3Q49.9 63 54.4 65.2Q59 67.3 61.1 70Q63.2 72.8 63.3 75.5Q63.3 78.1 61.9 80Q60.5 81.8 58.1 82.2Q55.6 82.6 52.7 80.7Q52 77.5 50.2 74.2Q48.4 71 46.1 68Q43.8 65.1 41.4 63ZM73.4 68.1Q82.8 69.8 88.5 72.8Q94.3 75.9 97 79.4Q99.6 83 99.9 86.4Q100.3 89.8 98.7 92.1Q97.2 94.4 94.5 94.9Q91.8 95.4 88.4 93.2Q87.4 88.9 85.1 84.4Q82.7 79.9 79.4 75.9Q76 71.8 72.6 68.9ZM26.5 65.8 42.3 67.1Q42 69.3 38.9 69.8V86.8Q38.9 87.9 39.6 88.3Q40.4 88.7 43.2 88.7H55.2Q58.4 88.7 61.1 88.7Q63.8 88.7 65 88.6Q66.3 88.5 66.9 88.2Q67.5 87.9 68.1 87.2Q69 85.9 70.2 82.9Q71.5 79.9 73 75.5H74.2L74.4 87.4Q77.1 88.4 78.1 89.5Q79 90.6 79 92.4Q79 94.4 77.8 95.8Q76.7 97.3 74 98.2Q71.3 99.1 66.3 99.5Q61.4 100 53.9 100H40.8Q35 100 31.9 99.1Q28.8 98.2 27.6 96Q26.5 93.8 26.5 89.5ZM16.3 67.7 17.7 67.8Q20 74.8 19.4 80.3Q18.9 85.7 16.5 89.3Q14.1 92.9 11.2 94.5Q8.1 96.2 4.8 95.4Q1.5 94.7 0.3 91.6Q-0.6 88.6 1 86.3Q2.5 84.1 5.1 82.9Q7.6 81.8 10 79.6Q12.5 77.4 14.2 74.3Q16 71.3 16.3 67.7Z';
  var FILTERS = [
    '<filter id="rough" x="-10%" y="-60%" width="120%" height="220%"><feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="2" seed="4" result="w"/><feDisplacementMap in="SourceGraphic" in2="w" scale="2.4" xChannelSelector="R" yChannelSelector="G"/></filter>',
    '<filter id="brush-edge" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.42" numOctaves="2" seed="21" result="w"/><feDisplacementMap in="SourceGraphic" in2="w" scale="1.6" xChannelSelector="R" yChannelSelector="G"/></filter>',
    '<filter id="soft-1" color-interpolation-filters="sRGB" x="-10%" y="-60%" width="120%" height="220%"><feGaussianBlur stdDeviation="2.6"/></filter>',
    '<filter id="soft-2" color-interpolation-filters="sRGB" x="-5%" y="-20%" width="110%" height="140%"><feGaussianBlur stdDeviation="0.9"/></filter>',
    '<filter id="wash-blur" color-interpolation-filters="sRGB" x="-5%" y="-200%" width="110%" height="500%"><feGaussianBlur stdDeviation="9"/></filter>',
    '<filter id="sealtex" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="3" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -5 0 0 0 4.1" result="speck"/><feComposite in="SourceGraphic" in2="speck" operator="in" result="sp"/><feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves="2" seed="11" result="w"/><feDisplacementMap in="sp" in2="w" scale="1.2" xChannelSelector="R" yChannelSelector="G"/></filter>'
  ];
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function smoothstep(t) { return t * t * (3 - 2 * t); }
  function seeded(text) {
    var h = 1779033703 ^ text.length;
    for (var i = 0; i < text.length; i++) { h = Math.imul(h ^ text.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    var a = h >>> 0;
    return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function ridgePoints(width, baseY, amp, seedText, bumps, roughness, lift) {
    var random = seeded(seedText), n = 129, md = new Array(n).fill(0);
    md[0] = random(); md[n - 1] = random();
    var step = n - 1, scale = 1;
    while (step > 1) { var half = step / 2; for (var i = half; i < n; i += step) md[i] = (md[i - half] + md[i + half]) / 2 + (random() - .5) * scale; step = half; scale *= roughness; }
    var peaks = [];
    for (var k = 0; k < bumps; k++) peaks.push({ x: ((k + .2 + random() * .6) / bumps) * width, h: .4 + random() * .6, wl: width / bumps * (.3 + random() * .4), wr: width / bumps * (.3 + random() * .4) });
    var points = [];
    for (var j = 0; j < n; j++) {
      var x = -40 + (j / (n - 1)) * (width + 80), sum = Math.exp(.7);
      peaks.forEach(function (p) { var d = (x - p.x) / (x < p.x ? p.wl : p.wr); sum += Math.exp(7 * p.h / (1 + d * d * 1.6)); });
      var env = Math.log(sum) / 7, u = clamp((x / width - .3) / .7, 0, 1), reach = lift ? 1 - lift + lift * 1.9 * smoothstep(u) : 1;
      points.push({ x: x, y: baseY - amp * reach * (env * .8 + (md[j] - .5) * .46) });
    }
    return points;
  }
  function pathFrom(points) {
    var d = 'M' + points[0].x.toFixed(1) + ' ' + points[0].y.toFixed(1);
    for (var i = 1; i < points.length - 1; i++) { var mx = (points[i].x + points[i + 1].x) / 2, my = (points[i].y + points[i + 1].y) / 2; d += 'Q' + points[i].x.toFixed(1) + ' ' + points[i].y.toFixed(1) + ' ' + mx.toFixed(1) + ' ' + my.toFixed(1); }
    return d;
  }
  function rangeSvg(id, width, height, points, o) {
    var ridge = pathFrom(points), top = Math.min.apply(null, points.map(function (p) { return p.y; }));
    var shape = ridge + 'L' + (width + 40) + ' ' + height + 'L-40 ' + height + 'Z', a = o.alpha, random = seeded(id + '-tex'), folds = '', texture = '';
    for (var f = 0; f < (o.folds || 0); f++) {
      var fr = pathFrom(ridgePoints(width, o.base + (f + 1) * o.foldGap, o.amp * (.55 - f * .12), id + '-fold-' + f, o.bumps + 2, .62, o.lift));
      folds += '<path d="' + fr + '" fill="none" style="stroke:rgba(var(--mtn-rgb),calc(' + (a * .7).toFixed(3) + ' * var(--mtn-k)))" stroke-width="' + o.wash * .8 + '" filter="url(#wash-blur)"/>';
      folds += '<path d="' + fr + '" fill="none" style="stroke:rgba(var(--mtn-rgb),calc(' + (a * .55).toFixed(3) + ' * var(--mtn-k)))" stroke-width="' + (o.edgeW * .8).toFixed(2) + '" stroke-dasharray="' + (60 + random() * 90).toFixed(0) + ' ' + (20 + random() * 60).toFixed(0) + ' ' + (30 + random() * 120).toFixed(0) + ' ' + (30 + random() * 40).toFixed(0) + '" filter="url(#rough)"/>';
    }
    if (o.trees) {
      for (var t = 0; t < o.trees; t++) {
        var p = points[Math.floor(4 + random() * (points.length - 8))], cluster = 2 + Math.floor(random() * 4);
        for (var c = 0; c < cluster; c++) {
          var s = 3.2 + random() * 4.2, x = p.x + (c - cluster / 2) * s * .7 + (random() - .5) * 2, y = p.y + 2 + random() * 5 + Math.abs(c - cluster / 2) * 1.6;
          texture += '<path d="M' + x.toFixed(1) + ' ' + (y - s * 2.2).toFixed(1) + 'L' + (x - s * .42).toFixed(1) + ' ' + y.toFixed(1) + 'L' + (x + s * .42).toFixed(1) + ' ' + y.toFixed(1) + 'Z" style="fill:rgba(var(--mtn-rgb),calc(' + (a * (.9 + random() * .5)).toFixed(3) + ' * var(--mtn-k)))"/>';
        }
      }
    }
    if (o.lamp) {
      var lp = points[Math.floor(points.length * o.lamp)];
      texture += '<circle cx="' + lp.x.toFixed(1) + '" cy="' + (lp.y + 3).toFixed(1) + '" r="7" style="fill:rgba(var(--lantern-rgb),.35)" filter="url(#soft-1)"/><rect x="' + (lp.x - 1.1).toFixed(1) + '" y="' + (lp.y + 1.8).toFixed(1) + '" width="2.2" height="2.4" style="fill:rgb(var(--lantern-rgb))"/>';
    }
    return '<svg width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '"><defs><linearGradient id="g-' + id + '" gradientUnits="userSpaceOnUse" x1="0" y1="' + top + '" x2="0" y2="' + height + '">' +
      '<stop offset="0" style="stop-color:rgb(var(--mtn-rgb));stop-opacity:calc(' + a.toFixed(3) + ' * var(--mtn-k))"/><stop offset=".45" style="stop-color:rgb(var(--mtn-rgb));stop-opacity:calc(' + (a * .45).toFixed(3) + ' * var(--mtn-k))"/><stop offset="1" style="stop-color:rgb(var(--mtn-rgb));stop-opacity:0"/></linearGradient>' +
      '<clipPath id="c-' + id + '"><path d="' + shape + '"/></clipPath></defs>' +
      '<path d="' + shape + '" fill="url(#g-' + id + ')"' + (o.blur ? ' filter="url(#' + o.blur + ')"' : '') + '/>' +
      '<g clip-path="url(#c-' + id + ')"><path d="' + ridge + '" fill="none" style="stroke:rgba(var(--mtn-rgb),calc(' + (a * .9).toFixed(3) + ' * var(--mtn-k)))" stroke-width="' + o.wash + '" filter="url(#wash-blur)"/>' + folds + '</g>' +
      '<path d="' + ridge + '" fill="none" style="stroke:rgba(var(--mtn-rgb),calc(' + (a * o.edge).toFixed(3) + ' * var(--mtn-k)))" stroke-width="' + o.edgeW + '" stroke-linecap="round" filter="url(#rough)"/>' + texture + '</svg>';
  }
  function smoothClosed(points) {
    var d = 'M' + points[0].x.toFixed(2) + ' ' + points[0].y.toFixed(2);
    for (var i = 1; i < points.length - 1; i++) { var mx = (points[i].x + points[i + 1].x) / 2, my = (points[i].y + points[i + 1].y) / 2; d += 'Q' + points[i].x.toFixed(2) + ' ' + points[i].y.toFixed(2) + ' ' + mx.toFixed(2) + ' ' + my.toFixed(2); }
    return d + 'Z';
  }
  function hankoSvg(seed) {
    var r = seeded(seed), inset = 2.2;
    var c = [{ x: inset + r() * .8, y: inset + r() * .8 }, { x: 40 - inset - r() * .8, y: inset + r() * .8 }, { x: 40 - inset - r() * .8, y: 40 - inset - r() * .8 }, { x: inset + r() * .8, y: 40 - inset - r() * .8 }];
    var pts = [];
    for (var s = 0; s < 4; s++) {
      var a = c[s], b = c[(s + 1) % 4];
      for (var i = 0; i < 9; i++) { var t = i / 9, w = (r() - .5) * .9; pts.push({ x: a.x + (b.x - a.x) * t - ((b.y - a.y) / 36) * w, y: a.y + (b.y - a.y) * t + ((b.x - a.x) / 36) * w }); }
    }
    pts.push(pts[0]);
    return '<svg viewBox="0 0 40 40" aria-hidden="true"><g filter="url(#sealtex)"><path class="body" d="' + smoothClosed(pts) + '"/>' +
      '<rect class="frame" x="5.4" y="5.4" width="29.2" height="29.2" rx="1.6" stroke-dasharray="' + (26 + r() * 30).toFixed(1) + ' 1.6 ' + (40 + r() * 20).toFixed(1) + ' 1.4"/>' +
      '<path class="glyph" d="' + IKI + '" transform="translate(9.5 9.5) scale(.21)"/>' + '</g></svg>';
  }
  function pilgrimSvg() {
    var robe = 'M21 33 C 18 46, 15 64, 13 86 C 20 89, 34 89, 41 86 C 39 70, 37 50, 34 33 Z';
    return '<svg viewBox="0 0 60 96"><path d="M17 89.5 l-3 4 M34 89.5 l3 4" style="stroke:var(--ink)" stroke-width="1.6" stroke-linecap="round"/><g class="p-all">' +
      '<g class="p-staff"><path d="M13 38 C 11 56, 9 76, 7 95" fill="none" style="stroke:var(--ink)" stroke-width="1.7" stroke-linecap="round"/></g>' +
      '<g class="p-body"><path d="' + robe + '" style="fill:rgba(var(--paper-rgb),.97)"/><path d="M21 33 C 18 46, 15 64, 13 86 C 16 87, 19 87.6, 22 87.8 C 21 70, 22 50, 24 34 Z" style="fill:rgba(var(--ink-rgb),.2)"/>' +
      '<path d="M21 33 C 18 46, 15 64, 13 86" fill="none" style="stroke:var(--ink)" stroke-width="2.6" stroke-linecap="round"/><path d="M34.5 36 C 36.5 52, 38.5 68, 41 86" fill="none" style="stroke:var(--ink)" stroke-width="1.1" stroke-linecap="round" opacity=".75"/>' +
      '<path d="M14 86 C 22 88.5, 33 88.5, 41 86" fill="none" style="stroke:var(--ink)" stroke-width="1.3" stroke-linecap="round" opacity=".85"/><path d="M21.5 34.5 C 25 41, 30 41.5, 34 35" fill="none" style="stroke:var(--ink)" stroke-width="1.8" stroke-linecap="round"/>' +
      '<path d="M27 41 C 27.5 47, 28 52, 27.4 57" fill="none" style="stroke:rgba(var(--ink-rgb),.7)" stroke-width="1.4" stroke-linecap="round"/></g>' +
      '<g class="p-arm"><path d="M33 34 C 37 44, 39 52, 42 60" fill="none" style="stroke:var(--ink)" stroke-width="2.4" stroke-linecap="round"/><path d="M42.5 60 L 44.3 65" style="stroke:var(--ink)" stroke-width=".8"/>' +
      '<ellipse cx="44.5" cy="71.5" rx="4.6" ry="5.8" style="fill:rgb(var(--lantern-rgb))" opacity=".95"/><ellipse cx="44.5" cy="72.4" rx="2" ry="2.8" style="fill:#FFF3D6" opacity=".55"/>' +
      '<rect x="41.4" y="64.6" width="6.2" height="1.8" rx=".6" style="fill:var(--ink)"/><rect x="41.4" y="76.6" width="6.2" height="1.6" rx=".6" style="fill:var(--ink)"/></g>' +
      '<g class="p-hat"><path d="M2 30 C 12 21, 24 13, 30 11 C 37 13, 48 21, 57 28 C 44 31.5, 16 32.5, 2 30 Z" style="fill:var(--ink)"/><path d="M8 31 C 22 33, 40 32.6, 52 29.6" fill="none" style="stroke:rgba(var(--paper-rgb),.35)" stroke-width=".7"/></g></g></svg>';
  }
  var SYNODIC_DAYS = 29.530588853, KNOWN_NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
  function moonPhase(date) {
    var days = (date.getTime() - KNOWN_NEW_MOON) / 864e5;
    return (((days % SYNODIC_DAYS) + SYNODIC_DAYS) % SYNODIC_DAYS) / SYNODIC_DAYS;
  }
  function phaseName(p) {
    return p < .0625 ? 'new moon' : p < .1875 ? 'waxing crescent' : p < .3125 ? 'first quarter' : p < .4375 ? 'waxing gibbous'
      : p < .5625 ? 'full moon' : p < .6875 ? 'waning gibbous' : p < .8125 ? 'last quarter' : p < .9375 ? 'waning crescent' : 'new moon';
  }
  root.Ink = { FILTERS: FILTERS, clamp: clamp, smoothstep: smoothstep, seeded: seeded, ridgePoints: ridgePoints, rangeSvg: rangeSvg, hankoSvg: hankoSvg, pilgrimSvg: pilgrimSvg, moonPhase: moonPhase, phaseName: phaseName };
})(window);
