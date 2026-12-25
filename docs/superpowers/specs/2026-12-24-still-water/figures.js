// Everyone and everything that stands on the water: the stone, the sitter, the
// walking pilgrim, the stepping stones and the heron. Each is drawn in ink at
// `s` pixels to a world unit, for a camera pitched by `sin` and `cos`.
(function (root) {
  'use strict';
  var Ink = root.Ink, TAU = Math.PI * 2;

  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function mix(a, b, k) { return a.map(function (v, i) { return Math.round(lerp(v, b[i], k)); }); }

  function slabPath(g, p, rx, rz, sin, seed) {
    g.beginPath();
    for (var i = 0; i <= 48; i++) {
      var a = i / 48 * TAU, k = 1 + .035 * Math.sin(a * 3 + seed) + .02 * Math.sin(a * 7 + seed * 2), x = p.x + Math.cos(a) * rx * k, y = p.y + Math.sin(a) * rz * sin * k;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath();
  }
  function slab(g, x, y, s, look, rx, rz, height, seed, alpha) {
    var c = look.colors, lift = height * s * look.cos;
    g.globalAlpha = alpha;
    g.fillStyle = rgba(c.day ? [172, 166, 156] : [22, 26, 33], 1);
    for (var d = 0; d <= 1; d += .125) { slabPath(g, { x: x, y: y - lift * d }, rx * s, rz * s, look.sin, seed); g.fill(); }
    g.fillStyle = rgba(c.day ? [212, 206, 196] : [35, 40, 49], 1); slabPath(g, { x: x, y: y - lift }, rx * s, rz * s, look.sin, seed); g.fill();
    g.strokeStyle = rgba(c.ink, .3); g.lineWidth = Math.max(.7, s * .0045); g.stroke();
    g.globalAlpha = 1;
  }

  // The stone, its lantern and, while nobody is there, the cushion.
  function place(g, s, ox, oy, look, empty, lit) {
    var c = look.colors, sin = look.sin, cos = look.cos;
    function at(x, y, z) { return { x: ox + x * s, y: oy - y * s * cos + z * s * sin }; }
    g.lineCap = 'round'; g.lineJoin = 'round';
    slab(g, ox, oy, s, look, .44, .345, .05, 1, 1);
    if (empty > .01) {
      var low = at(0, .055, .03), high = at(0, .125, .03), rx = .165 * s, rz = .125 * s * sin, tone = c.day ? [120, 108, 98] : [66, 72, 86];
      g.globalAlpha = empty; g.fillStyle = rgba(tone, 1);
      g.beginPath(); g.ellipse(low.x, low.y, rx * .94, rz, 0, 0, Math.PI); g.bezierCurveTo(low.x - rx * 1.12, lerp(low.y, high.y, .4), high.x - rx, high.y, high.x - rx * .82, high.y); g.lineTo(high.x + rx * .82, high.y); g.bezierCurveTo(high.x + rx, high.y, low.x + rx * 1.12, lerp(low.y, high.y, .4), low.x + rx * .94, low.y); g.fill();
      g.fillStyle = rgba(mix(tone, c.ink, .16), 1); g.beginPath(); g.ellipse(high.x, high.y, rx * .88, Math.max(1, rz * .9), 0, 0, TAU); g.fill();
      g.strokeStyle = rgba(c.ink, .4); g.lineWidth = Math.max(.7, s * .005); g.stroke();
      g.globalAlpha = 1;
    }
    var lamp = at(.345, .11, .1), w = .034 * s, h = (.05 * cos + .034 * sin) * s;
    if (lit < .01) return lamp;
    g.globalAlpha = lit;
    g.fillStyle = rgba(c.warm, .96); g.beginPath(); g.ellipse(lamp.x, lamp.y, w, h, 0, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,243,214,.6)'; g.beginPath(); g.ellipse(lamp.x, lamp.y + h * .12, w * .45, h * .5, 0, 0, TAU); g.fill();
    g.strokeStyle = rgba(c.ink, .9 * (1 - sin * sin)); g.lineWidth = s * .008; g.beginPath(); g.moveTo(lamp.x - w * .7, lamp.y - h * .92); g.lineTo(lamp.x + w * .7, lamp.y - h * .92); g.moveTo(lamp.x - w * .7, lamp.y + h * .92); g.lineTo(lamp.x + w * .7, lamp.y + h * .92); g.stroke();
    g.globalAlpha = 1;
    return lamp;
  }

  function sitter(g, s, ox, oy, look) {
    var c = look.colors, sin = look.sin, cos = look.cos, cream = c.ink, paper = c.paper, rise = .007 * look.breath;
    function at(x, y, z) { return { x: ox + x * s, y: oy - y * s * cos + z * s * sin }; }
    g.lineCap = 'round'; g.lineJoin = 'round';
    var a = at(-.4, .065, .16), b = at(.12, .065, .27);
    g.strokeStyle = rgba(cream, .75); g.lineWidth = s * .011; g.beginPath(); g.moveTo(a.x, a.y); g.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 + s * .006, b.x, b.y); g.stroke();
    // Knees wide on the stone, arms falling from round shoulders into the lap.
    var seat = at(0, .08, .03 + .045 * sin), rx = .275 * s, ry = (.19 * sin + .03 * cos) * s;
    function side(m) {
      return [at(.035 * m, .335 + rise, 0), at(.125 * m, .315 + rise, 0), at(.165 * m, .2, .02), at(.15 * m, .12, .03), { x: seat.x + rx * m, y: seat.y }, at(.23 * m, .13, .05)];
    }
    function flank(P) { g.moveTo(P[0].x, P[0].y); g.quadraticCurveTo(P[1].x, P[1].y, P[2].x, P[2].y); g.quadraticCurveTo(P[3].x, P[3].y, P[5].x, P[5].y); g.quadraticCurveTo(P[4].x, P[5].y, P[4].x, P[4].y); }
    var L = side(-1), R = side(1);
    function lap() { g.beginPath(); g.ellipse(seat.x, seat.y, rx, ry, 0, 0, TAU); }
    function robe() {
      g.beginPath(); flank(L);
      g.ellipse(seat.x, seat.y, rx, ry, 0, Math.PI, 0, true);
      g.quadraticCurveTo(R[4].x, R[5].y, R[5].x, R[5].y); g.quadraticCurveTo(R[3].x, R[3].y, R[2].x, R[2].y); g.quadraticCurveTo(R[1].x, R[1].y, R[0].x, R[0].y);
      g.closePath();
    }
    g.fillStyle = rgba(paper, 1); lap(); g.fill(); robe(); g.fill();
    g.fillStyle = rgba(cream, lerp(.17, .36, sin * sin)); lap(); g.fill();
    if (sin < .9) { g.fillStyle = rgba(cream, .17 * (1 - sin)); robe(); g.fill(); }
    var upright = 1 - Math.pow(sin, 6);
    g.strokeStyle = rgba(cream, .9 * upright); g.lineWidth = s * .012; g.beginPath(); flank(L); g.ellipse(seat.x, seat.y, rx, ry, 0, Math.PI, Math.PI * .4, true); g.stroke();
    g.lineWidth = s * .006; g.beginPath(); flank(R); g.ellipse(seat.x, seat.y, rx, ry, 0, 0, Math.PI * .4); g.stroke();
    if (sin > .5) { g.strokeStyle = rgba(cream, .85 * Math.pow(sin, 6)); g.lineWidth = s * .008; lap(); g.stroke(); }
    var h1 = at(-.1, .16, .09), h2 = at(.1, .16, .09), hands = at(0, .085, .16), v1 = at(.05, .3, .05), v2 = at(-.02, .17, .1);
    g.lineWidth = s * .006; g.strokeStyle = rgba(cream, .5); g.beginPath(); g.moveTo(h1.x, h1.y); g.quadraticCurveTo(hands.x, hands.y, h2.x, h2.y); g.moveTo(v1.x, v1.y); g.quadraticCurveTo(v1.x - s * .01, (v1.y + v2.y) / 2, v2.x, v2.y); g.stroke();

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
  }

  // The podcast's pilgrim, as a picture in this theme's ink.
  function walkerPicture(c) {
    var css = ':root{--ink:rgb(' + c.ink + ');--ink-rgb:' + c.ink + ';--paper-rgb:' + c.paper + ';--lantern-rgb:' + c.warm + '}', image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(Ink.pilgrimSvg().replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="480" ').replace('>', '><style>' + css + '</style>'));
    return image;
  }
  function walker(g, picture, s, x, y, stride, alpha, low) {
    var h = .7 * s, w = h * 60 / 96;
    g.save(); g.globalAlpha = alpha; g.translate(x, y - Math.abs(Math.sin(stride * Math.PI)) * .025 * s); g.rotate(Math.sin(stride * Math.PI) * .022); g.scale(1 + low * .12, 1 - low * .36);
    g.drawImage(picture, -w * .47, -h * .965, w, h); g.restore();
  }

  // --- the heron: units where it stands 1 tall, facing left ---------------------

  function standing(g, look, tall, turn, sway) {
    var c = look.colors, body = c.day ? [150, 156, 164] : [96, 108, 126], pale = c.day ? [236, 233, 226] : [214, 220, 228], line = c.ink;
    var hx = lerp(-.19, -.13, tall) + sway * .01, hy = lerp(.74, .945, tall), flip = turn;
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = rgba(line, .8); g.lineWidth = .013;
    g.beginPath(); g.moveTo(.03, .42); g.lineTo(.065, .21); g.lineTo(0, 0); g.moveTo(.09, .42); g.lineTo(.12, .2); g.lineTo(.075, 0); g.stroke();
    g.fillStyle = rgba(body, 1);
    g.beginPath(); g.moveTo(-.12, .57); g.bezierCurveTo(-.02, .68, .17, .6, .37, .35); g.bezierCurveTo(.25, .37, .12, .35, .02, .39); g.bezierCurveTo(-.08, .42, -.15, .48, -.12, .57); g.fill();
    g.strokeStyle = rgba(line, .7); g.lineWidth = .009; g.stroke();
    g.strokeStyle = rgba(line, .38); g.beginPath(); g.moveTo(-.02, .57); g.quadraticCurveTo(.13, .55, .3, .4); g.moveTo(.0, .5); g.quadraticCurveTo(.12, .48, .24, .4); g.stroke();
    function neck() { g.beginPath(); g.moveTo(-.075, .5); g.bezierCurveTo(-.28, .6, lerp(-.06, -.2, tall), lerp(.62, .74, tall), hx + lerp(.09, .055, tall), lerp(.68, .8, tall)); g.quadraticCurveTo(hx + .07, hy - .01, hx, hy); }
    g.strokeStyle = rgba(line, .75); g.lineWidth = .066; neck(); g.stroke();
    g.strokeStyle = rgba(pale, 1); g.lineWidth = .048; neck(); g.stroke();
    g.save(); g.translate(hx, hy); g.scale(flip, 1);
    g.fillStyle = rgba(c.day ? [201, 150, 70] : [224, 176, 104], 1); g.beginPath(); g.moveTo(-.02, .018); g.lineTo(-.215, -.018); g.lineTo(-.02, -.02); g.closePath(); g.fill();
    g.fillStyle = rgba(pale, 1); g.beginPath(); g.ellipse(0, 0, .042, .031, .12, 0, TAU); g.fill(); g.strokeStyle = rgba(line, .6); g.lineWidth = .008; g.stroke();
    g.strokeStyle = rgba(c.day ? line : [30, 36, 46], .95); g.lineWidth = .015; g.beginPath(); g.moveTo(-.03, .02); g.quadraticCurveTo(.04, .045, .16, -.02); g.stroke();
    g.fillStyle = rgba(c.day ? line : [18, 22, 29], 1); g.beginPath(); g.arc(-.016, .003, .007, 0, TAU); g.fill();
    g.restore();
  }
  function flying(g, look, flap, upright) {
    var c = look.colors, body = c.day ? [150, 156, 164] : [96, 108, 126], far = mix(body, c.paper, .4), pale = c.day ? [236, 233, 226] : [214, 220, 228], line = c.ink;
    g.save(); g.rotate(-upright * .8); g.lineCap = 'round'; g.lineJoin = 'round';
    function wing(a, tone, size, dx) {
      var tip = Math.sin(a) * .78 * size, elbow = Math.sin(a + .5) * .42 * size;
      g.fillStyle = rgba(tone, 1);
      g.beginPath(); g.moveTo(-.1 + dx, .035); g.bezierCurveTo(-.17 + dx, elbow * .7, -.1 + dx, elbow, .02 + dx, lerp(elbow, tip, .55)); g.quadraticCurveTo(.12 + dx, tip * 1.02, .27 + dx, tip);
      g.quadraticCurveTo(.25 + dx, tip * .8, .3 + dx, tip * .72); g.quadraticCurveTo(.24 + dx, tip * .58, .27 + dx, tip * .47); g.quadraticCurveTo(.2 + dx, tip * .3, .17 + dx, .02); g.closePath(); g.fill();
      g.strokeStyle = rgba(line, .62); g.lineWidth = .009; g.stroke();
    }
    wing(flap - .28, far, .86, .05);
    g.strokeStyle = rgba(line, .75); g.lineWidth = .013; g.beginPath(); g.moveTo(.2, -.01); g.lineTo(.62, -.05 - upright * .1); g.moveTo(.2, -.02); g.lineTo(.59, -.075 - upright * .14); g.stroke();
    g.fillStyle = rgba(body, 1); g.beginPath(); g.moveTo(-.2, .02); g.bezierCurveTo(-.1, .09, .1, .07, .27, -.01); g.bezierCurveTo(.1, -.075, -.12, -.09, -.2, .02); g.fill(); g.strokeStyle = rgba(line, .6); g.lineWidth = .008; g.stroke();
    g.strokeStyle = rgba(pale, 1); g.lineWidth = .06; g.beginPath(); g.moveTo(-.13, .0); g.bezierCurveTo(-.24, -.08, -.27, .02, -.24, .055); g.stroke();
    g.fillStyle = rgba(c.day ? [201, 150, 70] : [224, 176, 104], 1); g.beginPath(); g.moveTo(-.26, .075); g.lineTo(-.46, .04); g.lineTo(-.26, .038); g.closePath(); g.fill();
    g.fillStyle = rgba(pale, 1); g.beginPath(); g.ellipse(-.24, .06, .045, .032, .1, 0, TAU); g.fill();
    g.strokeStyle = rgba(c.day ? line : [30, 36, 46], .95); g.lineWidth = .014; g.beginPath(); g.moveTo(-.27, .08); g.quadraticCurveTo(-.2, .1, -.09, .06); g.stroke();
    wing(flap, body, 1, 0);
    g.restore();
  }

  root.Figures = { place: place, sitter: sitter, slab: slab, walkerPicture: walkerPicture, walker: walker, standing: standing, flying: flying, rgba: rgba, lerp: lerp };
})(window);
