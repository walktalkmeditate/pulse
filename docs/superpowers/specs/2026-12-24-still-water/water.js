// The sky and the lake, in one WebGL shader. The far ridges and stars are a flat
// picture at infinity; the water below the horizon reflects it, bent by the rings.
(function (root) {
  'use strict';
  var Ink = root.Ink;
  var RINGS = 16;
  var PANO_TOP = 0.62;

  var VERTEX = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }';
  var FRAGMENT = [
    'precision highp float;',
    'uniform vec2 uSize, uCenter, uTarget, uMoonPx; uniform float uScale;',
    'uniform vec3 uCam;', // pitch, distance, focal length in px
    'uniform float uTime, uStir, uBreath, uDawn, uDay, uMtnK, uPhase, uLamp;',
    'uniform vec3 uPaper, uMtn, uInk, uLit, uWarm, uMoon, uPano;',
    'uniform vec4 uRings[' + RINGS + '];',
    'uniform sampler2D uFar;',
    'float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
    'vec3 noised(vec2 x) {',
    '  vec2 i = floor(x), f = fract(x), u = f * f * (3. - 2. * f), du = 6. * f * (1. - f);',
    '  float a = hash(i), b = hash(i + vec2(1., 0.)), c = hash(i + vec2(0., 1.)), d = hash(i + vec2(1., 1.));',
    '  return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y, du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));',
    '}',
    'vec3 sky(vec2 p, vec2 q) {',
    '  float v = max(p.y, 0.);',
    '  vec3 col = uPaper + uMtn * uMtnK * mix(.075, -.03, uDay) * exp(-v * 5.);',
    '  vec2 g = vec2((p.x + .62) / .75, v / .3);',
    '  col = mix(col, uWarm, mix(.17, .12, uDay) * exp(-dot(g, g)));',
    '  col = mix(col, mix(uWarm, vec3(.86, .66, .62), .55), uDawn * .34 * exp(-v * 4.2));',
    '  float d = length(q);',
    '  col += (uLit - col) * mix(.34, .5, uDay) * exp(-max(d - 1., 0.) * .85) * step(1., d) * .62;',
    '  if (d < 1.06) {',
    '    float edge = cos(6.28318 * uPhase) * sqrt(max(1. - q.y * q.y, 0.));',
    '    float lit = uPhase < .5 ? smoothstep(-.04, .04, q.x - edge) : smoothstep(-.04, .04, -edge - q.x);',
    '    float blot = noised(q * 1.7 + 4.).x * .07;',
    '    vec3 disc = mix(mix(uPaper, uInk, .1), uLit * (1. - blot), lit);',
    '    col = mix(mix(disc, uInk, uDay * .22 * smoothstep(.86, 1., d)), col, smoothstep(.97, 1.04, d));',
    '  }',
    '  vec2 t = vec2((p.x - uPano.x) / (uPano.y - uPano.x), 1. - p.y / uPano.z);',
    '  if (t.y > 0. && t.y < 1.) { vec4 far = texture2D(uFar, vec2(clamp(t.x, 0., 1.), t.y)); col = col * (1. - far.a) + far.rgb; }',
    '  return col;',
    '}',
    'void main() {',
    '  vec2 px = vec2(gl_FragCoord.x, uSize.y * uScale - gl_FragCoord.y) / uScale;',
    '  float s = sin(uCam.x), c = cos(uCam.x);',
    '  vec2 a = vec2(px.x - uCenter.x, uCenter.y - px.y) / uCam.z;',
    '  vec3 dir = vec3(a.x, a.y * c - s, -c - a.y * s);',
    '  float rise = dir.y / max(-dir.z, .001);',
    '  vec3 col;',
    '  if (dir.y >= 0.) {',
    '    col = sky(vec2(dir.x / -dir.z, rise), vec2(px.x - uMoonPx.x, uMoonPx.y - px.y) / (uMoon.z * uCam.z));',
    '  } else {',
    '    float t = uCam.y * s / -dir.y;',
    '    vec2 P = uTarget + vec2(t * dir.x, uCam.y * c + t * dir.z);',
    '    float dist = t * length(dir), near = 1. / (1. + dist * dist * .012);',
    '    vec2 slope = vec2(0.);',
    '    float amp = mix(.0012, .075, uStir);',
    '    vec2 w = P * vec2(1.1, 1.5);',
    '    slope += noised(w * 1.3 + vec2(uTime * .10, uTime * .16)).yz * .55;',
    '    slope += noised(w * 3.1 + vec2(-uTime * .21, uTime * .24)).yz * .4;',
    '    slope += noised(w * 7.3 + vec2(uTime * .37, -uTime * .31)).yz * .22 * uStir;',
    '    slope *= amp * near;',
    '    float crest = 0.;',
    '    for (int i = 0; i < ' + RINGS + '; i++) {',
    '      vec4 ring = uRings[i];',
    '      if (ring.w <= 0.) continue;',
    '      vec2 d = P - ring.xy; float r = length(d), x = r - ring.z;',
    '      float env = ring.w * exp(-x * x * 42.);',
    '      slope += d / max(r, .02) * env * sin(x * 34.) * .06 * exp(-r * .95) * near;',
    '      float thin = .0065 + dist * .0018;',
    '      crest += ring.w * exp(-x * x / (thin * thin)) * near;',
    '    }',
    '    vec3 n = normalize(vec3(-slope.x, 1., -slope.y)), I = normalize(dir), R = reflect(I, n);',
    '    float facing = clamp(dot(-I, n), 0., 1.), fres = .15 + .85 * pow(1. - facing, 2.1);',
    '    vec3 deep = mix(uPaper * mix(.80, .955, uDay), uPaper + uMtn * uMtnK * .05 * (1. - 2. * uDay * .5), .25);',
    '    vec2 seen = vec2(R.x, max(R.y, 0.)) / max(-R.z, .02);',
    '    vec3 mirror = R.z < -.02 ? sky(seen, (seen - uMoon.xy) / uMoon.z) : uPaper;',
    '    col = mix(deep, mirror, fres);',
    '    col = mix(col, uInk, clamp(crest * mix(.30, .34, uDay), 0., .42));',
    '    vec2 L = P - vec2(.33, .12);',
    '    float glow = exp(-length(L) * 2.4) * (.8 + .2 * uBreath);',
    '    float off = clamp((L.x + slope.x * 6.) * 13., -9., 9.), path = exp(-off * off) * smoothstep(0., .12, L.y) * exp(-max(L.y, 0.) * 1.5) * c;',
    '    col = mix(col, uWarm, uLamp * (glow * .26 + path * .34));',
    '  }',
    '  float haze = exp(-abs(rise) * 26.) * step(-.9, dir.z / length(dir) * -1.);',
    '  col = mix(col, mix(uPaper, uMtn, mix(.30, .16, uDay)), haze * mix(.34, .30, uDay) * (.75 + .25 * uBreath));',
    '  col += (hash(px + fract(uTime)) - .5) * mix(.012, .016, uDay);',
    '  gl_FragColor = vec4(col, 1.);',
    '}'
  ].join('\n');

  function shader(gl, type, source) {
    var s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  function Water(canvas) {
    var gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
    if (!gl) return null;
    var program = gl.createProgram();
    gl.attachShader(program, shader(gl, gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, shader(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.bindAttribLocation(program, 0, 'p');
    gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]
      .forEach(function (p) { gl.texParameteri(gl.TEXTURE_2D, p[0], p[1]); });
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    var at = {}, scale = 1, size = [1, 1], packed = new Float32Array(RINGS * 4);
    function where(name) { return at[name] || (at[name] = gl.getUniformLocation(program, name)); }
    return {
      resize: function (w, h, s) {
        size = [w, h]; scale = s;
        canvas.width = Math.round(w * s); canvas.height = Math.round(h * s);
        gl.viewport(0, 0, canvas.width, canvas.height);
      },
      far: function (picture) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture); },
      draw: function (one, three, rings) {
        gl.uniform2f(where('uSize'), size[0], canvas.height / scale);
        gl.uniform1f(where('uScale'), scale);
        for (var k in one) gl.uniform1f(where(k), one[k]);
        for (var j in three) three[j].length === 2 ? gl.uniform2fv(where(j), three[j]) : gl.uniform3fv(where(j), three[j]);
        packed.fill(0);
        rings.slice(-RINGS).forEach(function (r, i) { packed.set([r.x, r.z, r.reach, r.strength], i * 4); });
        gl.uniform4fv(where('uRings[0]'), packed);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    };
  }

  var RANGES = [
    { id: 'far', base: .88, amp: .4, bumps: 3, lift: .82, alpha: .17, blur: 'soft-1', wash: 30, edge: .3, edgeW: 1, folds: 1, foldGap: .06, lamp: .57 },
    { id: 'mid', base: .945, amp: .2, bumps: 4, lift: .7, alpha: .26, blur: 'soft-2', wash: 22, edge: .5, edgeW: 1.2, folds: 2, foldGap: .03 },
    { id: 'near', base: .982, amp: .07, bumps: 5, lift: .45, alpha: .4, wash: 14, edge: .75, edgeW: 1.4, folds: 0, trees: 34 }
  ];

  // Paints the ridges and stars onto a canvas whose bottom edge is the horizon.
  function paintFar(range, focal, density, theme, done) {
    var w = Math.round((range[1] - range[0]) * focal), h = Math.round(PANO_TOP * focal), small = w < 1100;
    var css = ':root{--mtn-rgb:' + theme.mtn.join(',') + ';--mtn-k:' + theme.mtnK + ';--lantern-rgb:' + theme.warm.join(',') + '}';
    var body = RANGES.map(function (r) {
      var o = Object.assign({}, r, { base: h * r.base, amp: h * r.amp, foldGap: h * r.foldGap, bumps: small ? Math.max(2, r.bumps - 1) : r.bumps });
      return Ink.rangeSvg('lake-' + r.id, w, h, Ink.ridgePoints(w, o.base, o.amp, 'pulse-lake-' + r.id, o.bumps, .66, o.lift), o);
    }).join('');
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '"><style>' + css + '</style><defs>' + Ink.FILTERS.join('') + '</defs>' + body + '</svg>';
    var q = Math.min(density, 4096 / w), canvas = document.createElement('canvas'), pen = canvas.getContext('2d'), image = new Image();
    canvas.width = Math.round(w * q); canvas.height = Math.round(h * q);
    image.onload = function () {
      pen.scale(q, q);
      if (theme.stars) {
        var random = Ink.seeded('pulse-stars');
        for (var i = 0; i < Math.round(w * h / 5200); i++) {
          var y = Math.pow(random(), 1.25) * h * .96, size = .35 + Math.pow(random(), 5) * 1.35;
          pen.fillStyle = 'rgba(' + theme.ink.join(',') + ',' + ((.2 + random() * .55) * (1 - Math.pow(y / h, 3))).toFixed(3) + ')';
          pen.beginPath(); pen.arc(random() * w, y, size, 0, 7); pen.fill();
        }
      }
      pen.drawImage(image, 0, 0, w, h);
      done(canvas);
    };
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  root.Water = { make: Water, paintFar: paintFar, PANO_TOP: PANO_TOP };
})(window);
