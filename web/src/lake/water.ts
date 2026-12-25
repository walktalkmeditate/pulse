import { type Frame, tilt, type View } from './camera';
import type { Scene } from './lake';
import { type LakeLook, rgba, type Tone } from './looks';
import { MOST_RINGS } from './rings';
import { farShoreSvg, SKY_REACH } from './ridges';
import { seeded } from './seeded';

const MOST_TEXTURE = 4096;
const STAR_AREA = 5200;

/** Tonight's moon: where it hangs over the shore and how large it is, in the camera's focal lengths. */
export interface MoonPlace {
  across: number;
  up: number;
  radius: number;
}

/** The painted shore, and how far across the horizon it reaches. */
export interface Shore {
  picture: HTMLCanvasElement;
  from: number;
  to: number;
}

/** What draws the sky, the shore and the water under everything else. */
export interface Water {
  readonly canvas: HTMLCanvasElement;
  resize(frame: Frame, density: number): void;
  shore(shore: Shore): void;
  draw(scene: Scene, moon: MoonPlace, phase: number): void;
}

const VERTEX = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }';

// Above the horizon the sky is drawn as it is. Below it, each point of water
// mirrors the sky it faces, bent by its slope: a little noise when calm, more
// when stirred, and the rings.
const FRAGMENT = `
precision highp float;
uniform vec2 uSize, uCenter, uTarget, uMoonAt, uShore;
uniform vec3 uCam;
uniform float uScale, uTime, uStir, uBreath, uDawn, uDay, uRidge, uPhase, uReach, uLantern;
uniform vec3 uPaper, uMist, uInk, uLit, uWarm, uMoon;
uniform vec4 uRings[${MOST_RINGS}];
uniform sampler2D uFar;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

vec3 noised(vec2 x) {
  vec2 i = floor(x), f = fract(x), u = f * f * (3. - 2. * f), du = 6. * f * (1. - f);
  float a = hash(i), b = hash(i + vec2(1., 0.)), c = hash(i + vec2(0., 1.)), d = hash(i + vec2(1., 1.));
  return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y,
    du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
}

vec3 sky(vec2 p, vec2 fromMoon) {
  float up = max(p.y, 0.);
  vec3 col = uPaper + uMist * uRidge * mix(.075, -.03, uDay) * exp(-up * 5.);
  vec2 g = vec2((p.x + .62) / .75, up / .3);
  col = mix(col, uWarm, mix(.17, .12, uDay) * exp(-dot(g, g)));
  col = mix(col, mix(uWarm, vec3(.86, .66, .62), .55), uDawn * .34 * exp(-up * 4.2));
  float d = length(fromMoon);
  col += (uLit - col) * mix(.34, .5, uDay) * exp(-max(d - 1., 0.) * .85) * step(1., d) * .62;
  if (d < 1.06) {
    float edge = cos(6.28318 * uPhase) * sqrt(max(1. - fromMoon.y * fromMoon.y, 0.));
    float lit = uPhase < .5 ? smoothstep(-.04, .04, fromMoon.x - edge) : smoothstep(-.04, .04, -edge - fromMoon.x);
    vec3 disc = mix(mix(uPaper, uInk, .1), uLit * (1. - noised(fromMoon * 1.7 + 4.).x * .07), lit);
    col = mix(mix(disc, uInk, uDay * .22 * smoothstep(.86, 1., d)), col, smoothstep(.97, 1.04, d));
  }
  vec2 t = vec2((p.x - uShore.x) / (uShore.y - uShore.x), 1. - p.y / uReach);
  if (t.y > 0. && t.y < 1.) {
    vec4 far = texture2D(uFar, vec2(clamp(t.x, 0., 1.), t.y));
    col = col * (1. - far.a) + far.rgb;
  }
  return col;
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uSize.y * uScale - gl_FragCoord.y) / uScale;
  float s = sin(uCam.x), c = cos(uCam.x);
  vec2 a = vec2(px.x - uCenter.x, uCenter.y - px.y) / uCam.z;
  vec3 dir = vec3(a.x, a.y * c - s, -c - a.y * s);
  float rise = dir.y / max(-dir.z, .001);
  vec3 col;
  if (dir.y >= 0.) {
    col = sky(vec2(dir.x / -dir.z, rise), vec2(px.x - uMoonAt.x, uMoonAt.y - px.y) / (uMoon.z * uCam.z));
  } else {
    float t = uCam.y * s / -dir.y;
    vec2 P = uTarget + vec2(t * dir.x, uCam.y * c + t * dir.z);
    float dist = t * length(dir), near = 1. / (1. + dist * dist * .012);
    vec2 w = P * vec2(1.1, 1.5);
    vec2 slope = noised(w * 1.3 + vec2(uTime * .10, uTime * .16)).yz * .55
      + noised(w * 3.1 + vec2(-uTime * .21, uTime * .24)).yz * .4
      + noised(w * 7.3 + vec2(uTime * .37, -uTime * .31)).yz * .22 * uStir;
    slope *= mix(.0012, .075, uStir) * near;
    float crest = 0.;
    for (int i = 0; i < ${MOST_RINGS}; i++) {
      vec4 ring = uRings[i];
      if (ring.w <= 0.) continue;
      vec2 d = P - ring.xy;
      float r = length(d), x = r - ring.z, thin = .0065 + dist * .0018;
      slope += d / max(r, .02) * ring.w * exp(-x * x * 42.) * sin(x * 34.) * .06 * exp(-r * .95) * near;
      crest += ring.w * exp(-x * x / (thin * thin)) * near;
    }
    vec3 n = normalize(vec3(-slope.x, 1., -slope.y)), I = normalize(dir), R = reflect(I, n);
    float facing = clamp(dot(-I, n), 0., 1.), mirrored = .15 + .85 * pow(1. - facing, 2.1);
    vec3 deep = mix(uPaper * mix(.80, .955, uDay), uPaper + uMist * uRidge * .05 * (1. - uDay), .25);
    vec2 seen = vec2(R.x, max(R.y, 0.)) / max(-R.z, .02);
    col = mix(deep, R.z < -.02 ? sky(seen, (seen - uMoon.xy) / uMoon.z) : uPaper, mirrored);
    col = mix(col, uInk, clamp(crest * mix(.30, .34, uDay), 0., .42));
    vec2 L = P - vec2(.33, .12);
    float off = clamp((L.x + slope.x * 6.) * 13., -9., 9.);
    float path = exp(-off * off) * smoothstep(0., .12, L.y) * exp(-max(L.y, 0.) * 1.5) * c;
    col = mix(col, uWarm, uLantern * mix(1., .55, uDay) * (exp(-length(L) * 2.4) * (.8 + .2 * uBreath) * .26 + path * .34));
  }
  col = mix(col, mix(uPaper, uMist, mix(.30, .16, uDay)), exp(-abs(rise) * 26.) * mix(.34, .30, uDay) * (.75 + .25 * uBreath));
  col += (hash(px + fract(uTime)) - .5) * mix(.012, .016, uDay);
  gl_FragColor = vec4(col, 1.);
}`;

export function moonPlace(frame: Frame): MoonPlace {
  return frame.wide ? { across: 0.215, up: 0.285, radius: 0.027 } : { across: 0.27, up: 0.27, radius: 0.036 };
}

/** Where the moon's center shows on the screen. */
export function moonOnScreen(view: View, frame: Frame, moon: MoonPlace): { x: number; y: number } {
  const { sin, cos } = tilt(view);
  const depth = cos - moon.up * sin;
  return {
    x: view.cx * frame.width + (frame.focal * moon.across) / depth,
    y: view.cy * frame.height - (frame.focal * (moon.up * cos + sin)) / depth,
  };
}

/** Water that moves, by WebGL; nothing where the browser has none. */
export function movingWater(canvas: HTMLCanvasElement): Water | null {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = programOf(gl);
  if (!program) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [name, value] of [
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
  ] as const) {
    gl.texParameteri(gl.TEXTURE_2D, name, value);
  }
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

  const places = new Map<string, WebGLUniformLocation | null>();
  const set = (name: string, ...values: number[]) => {
    if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
    const place = places.get(name) ?? null;
    if (values.length === 1) gl.uniform1f(place, values[0]!);
    else if (values.length === 2) gl.uniform2f(place, values[0]!, values[1]!);
    else gl.uniform3f(place, values[0]!, values[1]!, values[2]!);
  };
  const tone = (name: string, color: Tone) => set(name, color[0] / 255, color[1] / 255, color[2] / 255);
  const packed = new Float32Array(MOST_RINGS * 4);
  let scale = 1;
  let across: [number, number] = [-1, 1];

  return {
    canvas,
    resize(frame, density) {
      scale = density;
      const [width, height] = [Math.round(frame.width * density), Math.round(frame.height * density)];
      if (canvas.width === width && canvas.height === height) return;
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    },
    shore({ picture, from, to }) {
      across = [from, to];
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    },
    draw({ view, frame, look, now, stir, breath, lantern, waves }, moon, phase) {
      const shown = moonOnScreen(view, frame, moon);
      set('uSize', frame.width, canvas.height / scale);
      set('uCenter', view.cx * frame.width, view.cy * frame.height);
      set('uTarget', view.tx, view.tz);
      set('uMoonAt', shown.x, shown.y);
      set('uShore', across[0], across[1]);
      set('uCam', (view.pitch * Math.PI) / 180, view.dist, frame.focal);
      set('uScale', scale);
      set('uTime', now);
      set('uStir', stir);
      set('uBreath', breath);
      set('uLantern', lantern);
      set('uDawn', view.dawn);
      set('uDay', look.theme === 'light' ? 1 : 0);
      set('uRidge', look.ridgeStrength);
      set('uPhase', phase);
      set('uReach', SKY_REACH);
      set('uMoon', moon.across, moon.up, moon.radius);
      tone('uPaper', look.paper);
      tone('uMist', look.ridge);
      tone('uInk', look.ink);
      tone('uLit', look.moon);
      tone('uWarm', look.lantern);
      packed.fill(0);
      waves.forEach((ring, i) => packed.set([ring.x, ring.z, ring.reach, ring.strength], i * 4));
      if (!places.has('uRings')) places.set('uRings', gl.getUniformLocation(program, 'uRings[0]'));
      gl.uniform4fv(places.get('uRings') ?? null, packed);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

function programOf(gl: WebGLRenderingContext): WebGLProgram | null {
  const program = gl.createProgram();
  if (!program) return null;
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

/** Water without WebGL: the shore and its still mirror image, with the rings drawn as lines. */
export function stillWater(canvas: HTMLCanvasElement): Water {
  let density = 1;
  let shore: Shore | null = null;
  return {
    canvas,
    resize(frame, wanted) {
      density = wanted;
      canvas.width = Math.round(frame.width * density);
      canvas.height = Math.round(frame.height * density);
    },
    shore(painted) {
      shore = painted;
    },
    draw({ view, frame, look, waves }, moon) {
      const pen = canvas.getContext('2d');
      if (!pen) return;
      const { sin, cos } = tilt(view);
      pen.setTransform(density, 0, 0, density, 0, 0);
      pen.globalAlpha = 1;
      pen.fillStyle = rgba(look.paper, 1);
      pen.fillRect(0, 0, frame.width, frame.height);
      const horizon = view.cy * frame.height - (frame.focal * sin) / Math.max(cos, 0.02);
      const center = view.cx * frame.width;
      const shown = moonOnScreen(view, frame, moon);
      if (horizon > -frame.height) {
        const size = moon.radius * frame.focal;
        const disc = (y: number, alpha: number) => {
          pen.globalAlpha = alpha;
          pen.fillStyle = rgba(look.moon, 1);
          pen.beginPath();
          pen.arc(shown.x, y, size, 0, Math.PI * 2);
          pen.fill();
        };
        disc(shown.y, 1);
        disc(2 * horizon - shown.y, 0.45);
        if (shore) {
          const [left, wide, high] = [center + shore.from * frame.focal, (shore.to - shore.from) * frame.focal, SKY_REACH * frame.focal];
          pen.globalAlpha = 1;
          pen.drawImage(shore.picture, left, horizon - high, wide, high);
          pen.globalAlpha = 0.5;
          pen.setTransform(density, 0, 0, -density, 0, 2 * horizon * density);
          pen.drawImage(shore.picture, left, horizon - high, wide, high);
          pen.setTransform(density, 0, 0, density, 0, 0);
        }
      }
      pen.globalAlpha = 1;
      pen.lineWidth = 1.2;
      for (const ring of waves) {
        const depth = view.dist - (ring.z - view.tz) * cos;
        if (depth <= 0) continue;
        const reach = (ring.reach * frame.focal) / depth;
        pen.strokeStyle = rgba(look.ink, 0.3 * ring.strength);
        pen.beginPath();
        pen.ellipse(center + ((ring.x - view.tx) * frame.focal) / depth, view.cy * frame.height + ((ring.z - view.tz) * sin * frame.focal) / depth, reach, reach * sin, 0, 0, Math.PI * 2);
        pen.stroke();
      }
    },
  };
}

/** Paints the ridges, and the stars at night, wide enough for every place the camera goes. */
export function paintShore(frame: Frame, look: LakeLook, density: number): Promise<Shore> {
  const [from, to] = frame.wide ? [-0.76, 0.52] : [-0.55, 0.55];
  const reach = { from: (from * frame.width) / frame.focal - 0.2, to: (to * frame.width) / frame.focal + 0.2 };
  const [width, height] = [Math.round((reach.to - reach.from) * frame.focal), Math.round(SKY_REACH * frame.focal)];
  const scale = Math.min(density, MOST_TEXTURE / width);
  const picture = document.createElement('canvas');
  picture.width = Math.round(width * scale);
  picture.height = Math.round(height * scale);
  const image = new Image();
  return new Promise((resolve, reject) => {
    image.onload = () => {
      const pen = picture.getContext('2d');
      if (pen) {
        pen.scale(scale, scale);
        if (look.theme === 'dark') stars(pen, width, height, look.ink);
        pen.drawImage(image, 0, 0, width, height);
      }
      resolve({ picture, ...reach });
    };
    image.onerror = () => reject(new Error('the far shore couldn’t be painted'));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(farShoreSvg(width, height, look))}`;
  });
}

function stars(pen: CanvasRenderingContext2D, width: number, height: number, ink: Tone): void {
  const random = seeded('pulse-stars');
  for (let i = 0; i < (width * height) / STAR_AREA; i += 1) {
    const y = random() ** 1.25 * height * 0.96;
    const size = 0.35 + random() ** 5 * 1.35;
    pen.fillStyle = rgba(ink, (0.2 + random() * 0.55) * (1 - (y / height) ** 3));
    pen.beginPath();
    pen.arc(random() * width, y, size, 0, Math.PI * 2);
    pen.fill();
  }
}
