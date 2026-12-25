import { clamp, project, smooth, tilt } from './camera';
import type { Layer, Scene } from './lake';
import { type LakeLook, mixTones, rgba, type Tone } from './looks';

type Pen = CanvasRenderingContext2D;
type Point = [x: number, y: number, z: number];

const QUIET_SECS = 60;
const COMING_SECS = 6.2;
const LEAVING_SECS = 5;
const RISING_SECS = 1.1;
const FOLDING_SECS = 0.4;
const FADING_SECS = 1.2;
/** Longer than this without a frame, and the lake was somewhere else in between. */
const AWAY_SECS = 0.5;
const PERCH = { wide: [-1.42, 0, -0.62] as Point, narrow: [-0.95, 0, -0.9] as Point };
const FROM: Point[] = [
  [5.4, 2.7, -4.6],
  [2.4, 2.35, -3.6],
  [0.2, 1.25, -1.5],
];
const TALL = 0.56;
const REFLECTED = 0.2;
const BEAT = { gliding: 2, flying: 7.4, turning: 8.5, rising: 10 };
const TURN = Math.PI * 2;

const PLUMAGE = {
  light: { body: [150, 156, 164] as Tone, pale: [236, 233, 226] as Tone, bill: [201, 150, 70] as Tone, dark: null, eye: null },
  dark: { body: [96, 108, 126] as Tone, pale: [214, 220, 228] as Tone, bill: [224, 176, 104] as Tone, dark: [30, 36, 46] as Tone, eye: [18, 22, 29] as Tone },
};

interface Visit {
  /** Seconds since it was first seen. */
  gone: number;
  /** When it turned to go, in the same seconds. */
  left: number | null;
  where: Point;
  landed: boolean;
}

/** A heron that comes to a lake nobody has touched for a minute, and leaves when somebody does. */
export class Heron implements Layer {
  private visit: Visit | null = null;
  private idle = 0;
  private now = 0;
  private shown = 0;

  under(scene: Scene): void {
    const touched = scene.idle < this.idle;
    this.idle = scene.idle;
    if (scene.now - this.now > AWAY_SECS) this.visit = null;
    this.now = scene.now;
    const { pitch, seal, seals } = scene.view;
    const welcome = pitch < 20 && Math.max(seal, seals) > 0.5;
    if (scene.reduced) {
      this.stay(scene, welcome && scene.idle > QUIET_SECS);
      return;
    }
    if (!this.visit && welcome && scene.idle > QUIET_SECS) this.visit = { gone: 0, left: null, where: FROM[0]!, landed: false };
    const visit = this.visit;
    if (!visit) return;
    visit.gone += scene.dt;
    if (visit.left === null && (touched || !welcome)) this.leave(scene, visit);
    if (visit.left !== null) this.drawLeaving(scene, visit, visit.gone - visit.left);
    else if (visit.gone < COMING_SECS) this.drawComing(scene, visit);
    else this.drawStanding(scene, visit);
  }

  /** Where motion is reduced it never flies: it is there, or it isn't. */
  private stay(scene: Scene, here: boolean): void {
    this.shown = clamp(this.shown + (here ? scene.dt : -scene.dt) / FADING_SECS, 0, 1);
    if (this.shown > 0) drawStanding(scene, this.shown, { tall: 1, turned: false, sway: 0 });
  }

  private leave(scene: Scene, visit: Visit): void {
    visit.left = visit.gone;
    if (visit.landed) ripple(scene);
  }

  private drawComing(scene: Scene, visit: Visit): void {
    const { gone } = visit;
    const [x, , z] = perchOn(scene);
    const slowing = 1 - (1 - gone / COMING_SECS) ** 1.45;
    visit.where = curve([...FROM, [x, 0.3, z]], slowing);
    const upright = smooth((gone - COMING_SECS + 1.7) / 1.5);
    const folded = smooth((gone - COMING_SECS + FOLDING_SECS) / FOLDING_SECS);
    const gliding = gone % 3.4 > 2.2 && upright < 0.1;
    drawFlying(scene, visit.where, 1 - folded, gone * (gliding ? BEAT.gliding : BEAT.flying), upright);
    if (folded > 0) drawStanding(scene, folded, { tall: 0.2, turned: false, sway: 0 });
  }

  private drawStanding(scene: Scene, visit: Visit): void {
    if (!visit.landed) {
      visit.landed = true;
      ripple(scene);
    }
    const { gone } = visit;
    const tall = smooth((gone - COMING_SECS) / 2.4) * (0.84 + 0.16 * Math.sin(gone * 0.33));
    drawStanding(scene, 1, { tall, turned: Math.sin(gone * 0.21) > 0.55, sway: Math.sin(gone * 0.6) });
  }

  private drawLeaving(scene: Scene, visit: Visit, gone: number): void {
    const k = gone / LEAVING_SECS;
    if (k >= 1) {
      this.visit = null;
      return;
    }
    if (!visit.landed) {
      const [x, y, z] = visit.where;
      drawFlying(scene, curve([[x, y, z], [x - 1, y + 0.5, z], [-4, 2, -3], [-7, 3, -4]], k), 1, visit.gone * BEAT.turning, 0);
      return;
    }
    const [x, , z] = perchOn(scene);
    const at = curve([[x, 0.27, z], [x - 0.5, 0.75, z - 0.1], [-3.2, 1.6, -2.2], [-7.5, 3, -4]], k ** 1.25);
    drawFlying(scene, at, 1, gone * BEAT.rising, 0.75 * (1 - smooth(gone / RISING_SECS)));
  }
}

function perchOn({ frame }: Scene): Point {
  return frame.wide ? PERCH.wide : PERCH.narrow;
}

function ripple(scene: Scene): void {
  const [x, , z] = perchOn(scene);
  scene.rings.add(x, z, 'landing', scene.now);
}

/** A point along a smooth way past four others. */
function curve([a, b, c, d]: Point[], k: number): Point {
  const m = 1 - k;
  return [0, 1, 2].map((i) => m ** 3 * a![i]! + 3 * m * m * k * b![i]! + 3 * m * k * k * c![i]! + k ** 3 * d![i]!) as Point;
}

interface Stance {
  /** How far its neck is stretched, from 0 to 1. */
  tall: number;
  turned: boolean;
  sway: number;
}

function drawStanding(scene: Scene, alpha: number, stance: Stance): void {
  const { pen, view, frame, look } = scene;
  const foot = project(view, frame, ...perchOn(scene));
  const scale = (TALL * frame.focal) / foot.depth;
  for (const [up, strength] of [
    [1, REFLECTED * tilt(view).cos],
    [-1, 1],
  ] as const) {
    pen.save();
    pen.translate(foot.x, foot.y);
    pen.scale(scale, scale * up);
    pen.globalAlpha = alpha * strength;
    standing(pen, look, stance);
    pen.restore();
  }
}

function drawFlying(scene: Scene, at: Point, alpha: number, beat: number, upright: number): void {
  const { pen, view, frame, look } = scene;
  const seen = project(view, frame, ...at);
  const scale = (TALL * frame.focal) / Math.max(0.6, seen.depth);
  pen.save();
  pen.translate(seen.x, seen.y);
  pen.scale(scale, -scale);
  pen.globalAlpha = alpha;
  flying(pen, look, beat, upright);
  pen.restore();
}

function mix(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

/** The heron on its feet, one unit tall with its feet at the origin, facing left. */
function standing(pen: Pen, look: LakeLook, { tall, turned, sway }: Stance): void {
  const { body, pale, bill, dark, eye } = PLUMAGE[look.theme];
  const line = look.ink;
  const head = { x: mix(-0.19, -0.13, tall) + sway * 0.01, y: mix(0.74, 0.945, tall) };
  pen.lineCap = 'round';
  pen.lineJoin = 'round';
  pen.strokeStyle = rgba(line, 0.8);
  pen.lineWidth = 0.013;
  pen.beginPath();
  pen.moveTo(0.03, 0.42);
  pen.lineTo(0.065, 0.21);
  pen.lineTo(0, 0);
  pen.moveTo(0.09, 0.42);
  pen.lineTo(0.12, 0.2);
  pen.lineTo(0.075, 0);
  pen.stroke();
  pen.fillStyle = rgba(body, 1);
  pen.beginPath();
  pen.moveTo(-0.12, 0.57);
  pen.bezierCurveTo(-0.02, 0.68, 0.17, 0.6, 0.37, 0.35);
  pen.bezierCurveTo(0.25, 0.37, 0.12, 0.35, 0.02, 0.39);
  pen.bezierCurveTo(-0.08, 0.42, -0.15, 0.48, -0.12, 0.57);
  pen.fill();
  pen.strokeStyle = rgba(line, 0.7);
  pen.lineWidth = 0.009;
  pen.stroke();
  pen.strokeStyle = rgba(line, 0.38);
  pen.beginPath();
  pen.moveTo(-0.02, 0.57);
  pen.quadraticCurveTo(0.13, 0.55, 0.3, 0.4);
  pen.moveTo(0, 0.5);
  pen.quadraticCurveTo(0.12, 0.48, 0.24, 0.4);
  pen.stroke();
  for (const [tone, alpha, width] of [
    [line, 0.75, 0.066],
    [pale, 1, 0.048],
  ] as const) {
    pen.strokeStyle = rgba(tone, alpha);
    pen.lineWidth = width;
    pen.beginPath();
    pen.moveTo(-0.075, 0.5);
    pen.bezierCurveTo(-0.28, 0.6, mix(-0.06, -0.2, tall), mix(0.62, 0.74, tall), head.x + mix(0.09, 0.055, tall), mix(0.68, 0.8, tall));
    pen.quadraticCurveTo(head.x + 0.07, head.y - 0.01, head.x, head.y);
    pen.stroke();
  }
  pen.save();
  pen.translate(head.x, head.y);
  pen.scale(turned ? -1 : 1, 1);
  pen.fillStyle = rgba(bill, 1);
  pen.beginPath();
  pen.moveTo(-0.02, 0.018);
  pen.lineTo(-0.215, -0.018);
  pen.lineTo(-0.02, -0.02);
  pen.closePath();
  pen.fill();
  pen.fillStyle = rgba(pale, 1);
  pen.beginPath();
  pen.ellipse(0, 0, 0.042, 0.031, 0.12, 0, TURN);
  pen.fill();
  pen.strokeStyle = rgba(line, 0.6);
  pen.lineWidth = 0.008;
  pen.stroke();
  pen.strokeStyle = rgba(dark ?? line, 0.95);
  pen.lineWidth = 0.015;
  pen.beginPath();
  pen.moveTo(-0.03, 0.02);
  pen.quadraticCurveTo(0.04, 0.045, 0.16, -0.02);
  pen.stroke();
  pen.fillStyle = rgba(eye ?? line, 1);
  pen.beginPath();
  pen.arc(-0.016, 0.003, 0.007, 0, TURN);
  pen.fill();
  pen.restore();
}

/** The heron on the wing, at the same scale, its middle at the origin. */
function flying(pen: Pen, look: LakeLook, beat: number, upright: number): void {
  const { body, pale, bill, dark } = PLUMAGE[look.theme];
  const line = look.ink;
  const wing = (turn: number, tone: Tone, size: number, along: number) => {
    const [tip, elbow] = [Math.sin(turn) * 0.78 * size, Math.sin(turn + 0.5) * 0.42 * size];
    pen.fillStyle = rgba(tone, 1);
    pen.beginPath();
    pen.moveTo(-0.1 + along, 0.035);
    pen.bezierCurveTo(-0.17 + along, elbow * 0.7, -0.1 + along, elbow, 0.02 + along, mix(elbow, tip, 0.55));
    pen.quadraticCurveTo(0.12 + along, tip * 1.02, 0.27 + along, tip);
    pen.quadraticCurveTo(0.25 + along, tip * 0.8, 0.3 + along, tip * 0.72);
    pen.quadraticCurveTo(0.24 + along, tip * 0.58, 0.27 + along, tip * 0.47);
    pen.quadraticCurveTo(0.2 + along, tip * 0.3, 0.17 + along, 0.02);
    pen.closePath();
    pen.fill();
    pen.strokeStyle = rgba(line, 0.62);
    pen.lineWidth = 0.009;
    pen.stroke();
  };
  pen.rotate(-upright * 0.8);
  pen.lineCap = 'round';
  pen.lineJoin = 'round';
  wing(beat - 0.28, mixTones(body, look.paper, 0.4), 0.86, 0.05);
  pen.strokeStyle = rgba(line, 0.75);
  pen.lineWidth = 0.013;
  pen.beginPath();
  pen.moveTo(0.2, -0.01);
  pen.lineTo(0.62, -0.05 - upright * 0.1);
  pen.moveTo(0.2, -0.02);
  pen.lineTo(0.59, -0.075 - upright * 0.14);
  pen.stroke();
  pen.fillStyle = rgba(body, 1);
  pen.beginPath();
  pen.moveTo(-0.2, 0.02);
  pen.bezierCurveTo(-0.1, 0.09, 0.1, 0.07, 0.27, -0.01);
  pen.bezierCurveTo(0.1, -0.075, -0.12, -0.09, -0.2, 0.02);
  pen.fill();
  pen.strokeStyle = rgba(line, 0.6);
  pen.lineWidth = 0.008;
  pen.stroke();
  pen.strokeStyle = rgba(pale, 1);
  pen.lineWidth = 0.06;
  pen.beginPath();
  pen.moveTo(-0.13, 0);
  pen.bezierCurveTo(-0.24, -0.08, -0.27, 0.02, -0.24, 0.055);
  pen.stroke();
  pen.fillStyle = rgba(bill, 1);
  pen.beginPath();
  pen.moveTo(-0.26, 0.075);
  pen.lineTo(-0.46, 0.04);
  pen.lineTo(-0.26, 0.038);
  pen.closePath();
  pen.fill();
  pen.fillStyle = rgba(pale, 1);
  pen.beginPath();
  pen.ellipse(-0.24, 0.06, 0.045, 0.032, 0.1, 0, TURN);
  pen.fill();
  pen.strokeStyle = rgba(dark ?? line, 0.95);
  pen.lineWidth = 0.014;
  pen.beginPath();
  pen.moveTo(-0.27, 0.08);
  pen.quadraticCurveTo(-0.2, 0.1, -0.09, 0.06);
  pen.stroke();
  wing(beat, body, 1, 0);
}
