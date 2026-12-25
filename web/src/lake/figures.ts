import { clamp, project, tilt } from './camera';
import type { Scene } from './lake';
import { type LakeLook, mixTones, rgba, type Tone } from './looks';

const TURN = Math.PI * 2;
const HAT_RIBS = 18;
const FLAME: Tone = [255, 243, 214];
const REFLECTION = 0.34;
const SLICE = 2;

type Pen = CanvasRenderingContext2D;
interface Point {
  x: number;
  y: number;
}

/** Where and how large a figure is drawn: `scale` pixels to a unit, its foot at `x`, `y`, seen at the camera's tilt. */
export interface Pose {
  look: LakeLook;
  sin: number;
  cos: number;
  scale: number;
  x: number;
  y: number;
  breath: number;
}

function at(pose: Pose, x: number, y: number, z: number): Point {
  const { scale, sin, cos } = pose;
  return { x: pose.x + x * scale, y: pose.y - y * scale * cos + z * scale * sin };
}

export function light(pen: Pen, { x, y }: Point, reach: number, tone: Tone, alpha: number): void {
  const glow = pen.createRadialGradient(x, y, 0, x, y, reach);
  glow.addColorStop(0, rgba(tone, alpha));
  glow.addColorStop(0.3, rgba(tone, alpha * 0.34));
  glow.addColorStop(1, rgba(tone, 0));
  pen.fillStyle = glow;
  pen.beginPath();
  pen.arc(x, y, reach, 0, TURN);
  pen.fill();
}

/** A flat stone: half its width and depth, its height above the water, and a number its uneven edge comes from. */
export interface Slab {
  rx: number;
  rz: number;
  height: number;
  seed: number;
}

const STONE: Slab = { rx: 0.44, rz: 0.345, height: 0.05, seed: 1 };

function slab(pen: Pen, pose: Pose, { rx, rz, seed }: Slab, lift: number): void {
  const { scale, sin } = pose;
  const center = at(pose, 0, lift, 0);
  pen.beginPath();
  for (let i = 0; i <= 48; i += 1) {
    const angle = (i / 48) * TURN;
    const cut = 1 + 0.035 * Math.sin(angle * 3 + seed) + 0.02 * Math.sin(angle * 7 + seed * 2);
    const [x, y] = [center.x + Math.cos(angle) * rx * scale * cut, center.y + Math.sin(angle) * rz * scale * sin * cut];
    if (i === 0) pen.moveTo(x, y);
    else pen.lineTo(x, y);
  }
  pen.closePath();
}

export function stoneAt(pen: Pen, pose: Pose, stone: Slab): void {
  const { look, scale } = pose;
  pen.fillStyle = rgba(look.stone.side, 1);
  for (let i = 0; i <= 8; i += 1) {
    slab(pen, pose, stone, (stone.height * i) / 8);
    pen.fill();
  }
  pen.fillStyle = rgba(look.stone.top, 1);
  slab(pen, pose, stone, stone.height);
  pen.fill();
  pen.strokeStyle = rgba(look.ink, 0.3);
  pen.lineWidth = Math.max(0.7, scale * 0.0045);
  pen.stroke();
}

function drawPlace(pen: Pen, pose: Pose, empty: number, lit: number): Point {
  const { look, scale, sin, cos } = pose;
  stoneAt(pen, pose, STONE);
  if (empty > 0.01) drawCushion(pen, pose, empty);

  const lantern = at(pose, 0.345, 0.11, 0.1);
  if (lit < 0.01) return lantern;
  pen.globalAlpha = lit;
  const [w, h] = [0.034 * scale, (0.05 * cos + 0.034 * sin) * scale];
  pen.fillStyle = rgba(look.lantern, 0.96);
  pen.beginPath();
  pen.ellipse(lantern.x, lantern.y, w, h, 0, 0, TURN);
  pen.fill();
  pen.fillStyle = rgba(FLAME, 0.6);
  pen.beginPath();
  pen.ellipse(lantern.x, lantern.y + h * 0.12, w * 0.45, h * 0.5, 0, 0, TURN);
  pen.fill();
  pen.strokeStyle = rgba(look.ink, 0.9 * (1 - sin * sin));
  pen.lineWidth = scale * 0.008;
  pen.beginPath();
  for (const side of [-1, 1]) {
    pen.moveTo(lantern.x - w * 0.7, lantern.y + side * h * 0.92);
    pen.lineTo(lantern.x + w * 0.7, lantern.y + side * h * 0.92);
  }
  pen.stroke();
  pen.globalAlpha = 1;
  return lantern;
}

function drawCushion(pen: Pen, pose: Pose, alpha: number): void {
  const { look, scale, sin } = pose;
  const [low, high] = [at(pose, 0, 0.055, 0.03), at(pose, 0, 0.125, 0.03)];
  const [rx, rz] = [0.165 * scale, 0.125 * scale * sin];
  const middle = low.y + (high.y - low.y) * 0.4;
  pen.globalAlpha = alpha;
  pen.fillStyle = rgba(look.cushion, 1);
  pen.beginPath();
  pen.ellipse(low.x, low.y, rx * 0.94, rz, 0, 0, Math.PI);
  pen.bezierCurveTo(low.x - rx * 1.12, middle, high.x - rx, high.y, high.x - rx * 0.82, high.y);
  pen.lineTo(high.x + rx * 0.82, high.y);
  pen.bezierCurveTo(high.x + rx, high.y, low.x + rx * 1.12, middle, low.x + rx * 0.94, low.y);
  pen.fill();
  pen.fillStyle = rgba(mixTones(look.cushion, look.ink, 0.16), 1);
  pen.beginPath();
  pen.ellipse(high.x, high.y, rx * 0.88, Math.max(1, rz * 0.9), 0, 0, TURN);
  pen.fill();
  pen.strokeStyle = rgba(look.ink, 0.4);
  pen.lineWidth = Math.max(0.7, scale * 0.005);
  pen.stroke();
  pen.globalAlpha = 1;
}

/** The pilgrim, seated: knees wide on the stone, arms falling from round shoulders into the lap, the staff laid down. */
function drawSitter(pen: Pen, pose: Pose): void {
  const { look, scale, sin, cos } = pose;
  const { ink, paper } = look;
  const rise = 0.007 * pose.breath;
  const [staffFrom, staffTo] = [at(pose, -0.4, 0.065, 0.16), at(pose, 0.12, 0.065, 0.27)];
  pen.strokeStyle = rgba(ink, 0.75);
  pen.lineWidth = scale * 0.011;
  pen.beginPath();
  pen.moveTo(staffFrom.x, staffFrom.y);
  pen.lineTo(staffTo.x, staffTo.y);
  pen.stroke();

  const seat = at(pose, 0, 0.08, 0.03 + 0.045 * sin);
  const [rx, ry] = [0.275 * scale, (0.19 * sin + 0.03 * cos) * scale];
  const flank = (side: number) => ({
    neck: at(pose, 0.035 * side, 0.335 + rise, 0),
    shoulder: at(pose, 0.125 * side, 0.315 + rise, 0),
    arm: at(pose, 0.165 * side, 0.2, 0.02),
    hip: at(pose, 0.15 * side, 0.12, 0.03),
    thigh: at(pose, 0.23 * side, 0.13, 0.05),
    knee: { x: seat.x + rx * side, y: seat.y },
  });
  const [left, right] = [flank(-1), flank(1)];
  const down = (f: ReturnType<typeof flank>) => {
    pen.moveTo(f.neck.x, f.neck.y);
    pen.quadraticCurveTo(f.shoulder.x, f.shoulder.y, f.arm.x, f.arm.y);
    pen.quadraticCurveTo(f.hip.x, f.hip.y, f.thigh.x, f.thigh.y);
    pen.quadraticCurveTo(f.knee.x, f.thigh.y, f.knee.x, f.knee.y);
  };
  const lap = () => {
    pen.beginPath();
    pen.ellipse(seat.x, seat.y, rx, ry, 0, 0, TURN);
  };
  const robe = () => {
    pen.beginPath();
    down(left);
    pen.ellipse(seat.x, seat.y, rx, ry, 0, Math.PI, 0, true);
    pen.quadraticCurveTo(right.knee.x, right.thigh.y, right.thigh.x, right.thigh.y);
    pen.quadraticCurveTo(right.hip.x, right.hip.y, right.arm.x, right.arm.y);
    pen.quadraticCurveTo(right.shoulder.x, right.shoulder.y, right.neck.x, right.neck.y);
    pen.closePath();
  };
  pen.fillStyle = rgba(paper, 1);
  lap();
  pen.fill();
  robe();
  pen.fill();
  pen.fillStyle = rgba(ink, 0.17 + 0.19 * sin * sin);
  lap();
  pen.fill();
  pen.fillStyle = rgba(ink, 0.17 * (1 - sin));
  robe();
  pen.fill();
  const upright = 1 - sin ** 6;
  pen.strokeStyle = rgba(ink, 0.9 * upright);
  pen.lineWidth = scale * 0.012;
  pen.beginPath();
  down(left);
  pen.ellipse(seat.x, seat.y, rx, ry, 0, Math.PI, Math.PI * 0.4, true);
  pen.stroke();
  pen.lineWidth = scale * 0.006;
  pen.beginPath();
  down(right);
  pen.ellipse(seat.x, seat.y, rx, ry, 0, 0, Math.PI * 0.4);
  pen.stroke();
  pen.strokeStyle = rgba(ink, 0.85 * (1 - upright));
  pen.lineWidth = scale * 0.008;
  lap();
  pen.stroke();

  const [cuffLeft, cuffRight, hands] = [at(pose, -0.1, 0.16, 0.09), at(pose, 0.1, 0.16, 0.09), at(pose, 0, 0.085, 0.16)];
  const [collar, belt] = [at(pose, 0.05, 0.3, 0.05), at(pose, -0.02, 0.17, 0.1)];
  pen.strokeStyle = rgba(ink, 0.5);
  pen.lineWidth = scale * 0.006;
  pen.beginPath();
  pen.moveTo(cuffLeft.x, cuffLeft.y);
  pen.quadraticCurveTo(hands.x, hands.y, cuffRight.x, cuffRight.y);
  pen.moveTo(collar.x, collar.y);
  pen.quadraticCurveTo(collar.x - scale * 0.01, (collar.y + belt.y) / 2, belt.x, belt.y);
  pen.stroke();
  drawHat(pen, pose, rise);
}

/** The kasa: a cone from the side, and from above the ribbed round at the middle of the seal. */
function drawHat(pen: Pen, pose: Pose, rise: number): void {
  const { look, scale, sin, cos } = pose;
  const [brim, tip] = [at(pose, 0, 0.365 + rise, 0), at(pose, 0, 0.47 + rise, 0)];
  const rx = 0.205 * scale;
  const ry = Math.max(rx * sin, 0.012 * scale);
  const height = brim.y - tip.y;
  pen.fillStyle = rgba(look.shade, 0.95);
  pen.beginPath();
  pen.ellipse(brim.x, brim.y + 0.035 * scale * cos, 0.06 * scale, (0.05 * cos + 0.01) * scale, 0, 0, TURN);
  pen.fill();
  pen.fillStyle = rgba(look.ink, 1);
  pen.beginPath();
  pen.ellipse(brim.x, brim.y, rx, ry, 0, 0, TURN);
  pen.fill();
  if (height > ry) {
    const touch = Math.asin(ry / height);
    const [tx, ty] = [rx * Math.cos(touch), ry * Math.sin(touch)];
    pen.beginPath();
    pen.moveTo(brim.x - tx, brim.y - ty);
    pen.quadraticCurveTo(brim.x - tx * 0.35, tip.y + height * 0.3, tip.x, tip.y);
    pen.quadraticCurveTo(brim.x + tx * 0.35, tip.y + height * 0.3, brim.x + tx, brim.y - ty);
    pen.closePath();
    pen.fill();
  }
  pen.strokeStyle = rgba(look.paper, 0.3);
  pen.lineWidth = Math.max(0.6, scale * 0.0035);
  pen.beginPath();
  for (let i = 0; i < HAT_RIBS; i += 1) {
    const angle = (i / HAT_RIBS) * TURN + 0.1;
    const behind = Math.sin(angle) < -0.05 && height > ry * 0.8;
    if (behind) continue;
    const [x, y] = [brim.x + Math.cos(angle) * rx * 0.97, brim.y + Math.sin(angle) * ry * 0.97];
    pen.moveTo(tip.x + (x - tip.x) * 0.12, tip.y + (y - tip.y) * 0.12);
    pen.lineTo(x, y);
  }
  pen.stroke();
  if (sin <= 0.5) return;
  pen.strokeStyle = rgba(look.paper, 0.6 * (sin - 0.5));
  for (const ring of [0.36, 0.7]) {
    pen.beginPath();
    pen.ellipse(tip.x + (brim.x - tip.x) * ring, tip.y + (brim.y - tip.y) * ring, rx * ring, ry * ring, 0, 0, TURN);
    pen.stroke();
  }
}

/** The stone with its lantern, whoever is on it, and their reflection. */
export class Stone {
  private readonly reflected = document.createElement('canvas');
  private readonly sitterAlone = document.createElement('canvas');

  draw(scene: Scene): void {
    const { pen, view, frame, look, rings, now } = scene;
    const foot = project(view, frame, 0, 0, 0);
    if (foot.depth < 0.4) return;
    const { sin, cos } = tilt(view);
    const pose: Pose = { look, sin, cos, scale: frame.focal / foot.depth, x: foot.x, y: foot.y, breath: scene.breath };
    const { scale } = pose;
    if (foot.x < -scale || foot.x > frame.width + scale || foot.y > frame.height + scale) return;
    pen.lineCap = 'round';
    pen.lineJoin = 'round';

    const mirrored = cos ** 3 * REFLECTION;
    const [w, h] = [Math.ceil(scale * 1.2), Math.ceil(scale * 0.66)];
    const twin = mirrored > 0.02 ? sized(this.reflected, w, h, 1) : null;
    if (twin) {
      const waterline = h - scale * 0.1;
      this.place(twin, { ...pose, x: w / 2, y: waterline }, scene, 1);
      const shore = foot.y + 0.34 * scale * sin;
      for (let y = 0; y < waterline; y += SLICE) {
        const z = 0.34 + y / (scale * Math.max(sin, 0.12));
        const sway = Math.sin(y * 0.22 + now * 1.6) * (0.4 + scene.stir * 7) * (y / waterline);
        pen.globalAlpha = mirrored * (1 - (y / waterline) * 0.75);
        pen.drawImage(this.reflected, 0, waterline - y - SLICE, w, SLICE, foot.x - w / 2 + rings.shift(z, 0, z) * scale * 1.4 + sway, shore + y, w, SLICE);
      }
      pen.globalAlpha = 1;
    }
    const lantern = this.place(pen, pose, scene, scene.density);
    const glow = (look.theme === 'light' ? 0.2 : 0.4) * (0.82 + 0.18 * scene.breath);
    light(pen, lantern, scale * 0.52, look.lantern, glow * scene.lantern);
  }

  /** Draws the stone, then the sitter as one picture, so a sitter half there never shows their own bones. */
  private place(pen: Pen, pose: Pose, { view: { sitter }, lantern: lit }: Scene, density: number): Point {
    const lantern = drawPlace(pen, pose, 1 - sitter, lit);
    if (sitter > 0.99) {
      drawSitter(pen, pose);
    } else if (sitter > 0.01) {
      const [w, h] = [Math.ceil(pose.scale * 1.2), Math.ceil(pose.scale * 1.1)];
      const alone = sized(this.sitterAlone, w, h, density);
      if (alone) {
        drawSitter(alone, { ...pose, x: w / 2, y: h * 0.62 });
        pen.globalAlpha = clamp(sitter, 0, 1);
        pen.drawImage(this.sitterAlone, pose.x - w / 2, pose.y - h * 0.62, w, h);
        pen.globalAlpha = 1;
      }
    }
    return lantern;
  }
}

/** The canvas's pen, wiped and scaled to `w` × `h` at `density`. */
export function sized(canvas: HTMLCanvasElement, w: number, h: number, density: number): Pen | null {
  const pen = canvas.getContext('2d');
  if (!pen) return null;
  const [width, height] = [Math.round(w * density), Math.round(h * density)];
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.clearRect(0, 0, width, height);
  pen.setTransform(density, 0, 0, density, 0, 0);
  pen.lineCap = 'round';
  pen.lineJoin = 'round';
  return pen;
}
