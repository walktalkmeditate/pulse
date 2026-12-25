import type { Seal } from '../types';
import { clamp, type Frame, tilt, type View } from './camera';
import type { Layer, Scene } from './lake';
import { rgba, type Tone, toneOf } from './looks';
import { type Arc, BOUNDARY, SETTLING_REACH, sealUntil } from './seal-geometry';

/** Where seals float around the stone, the newest sit's first. */
const SPOTS: [number, number][] = [
  [-1.9, 0.55],
  [1.95, -0.7],
  [-1.45, -1.9],
  [1.3, -2.7],
  [3.6, -2.2],
  [-3.7, -1.3],
  [-0.3, -3.9],
  [-2.9, -4.2],
  [2.7, -5.1],
  [5.2, -5.0],
  [0.7, -7.0],
  [-4.9, -6.8],
  [3.6, -8.4],
  [-1.8, -8.8],
];
export const MOST_AFLOAT = SPOTS.length;
const LEAST_SIZE = 0.5;
const GROWS_BY = 0.32;
const GROWS_UNTIL_MINUTES = 45;
const DRIFT_SECS = 1.5;
const SWAY = 0.05;
const FINE_LINE = 0.011;
const DASH_STEP = 0.16;
const BOUNDARY_STEP = 0.12;

/** A seal to float, and what to call it by. */
export interface Afloat {
  id: string;
  seal: Seal;
}

/** Lines of one width on a seal whose outer ring has a radius of one, each as x, z, x, z… */
interface Lines {
  width: number;
  paths: number[][];
}

interface Pad extends Afloat {
  lines: Lines[];
  x: number;
  z: number;
  size: number;
  full: number;
  sway: number;
}

/** Past sits, floating around the stone: new ones close by, older ones toward the far shore. */
export class Floating implements Layer {
  private pads: Pad[] = [];

  constructor(private readonly inkOf: (practice: string, theme: 'light' | 'dark') => string) {}

  get afloat(): Afloat[] {
    return this.pads;
  }

  /** Floats the newest of `seals`, which are given newest first; one already afloat drifts to its place. */
  set(seals: Afloat[]): void {
    const here = new Map(this.pads.map((pad) => [pad.id, pad]));
    this.pads = seals.slice(0, MOST_AFLOAT).map((sit, i) => here.get(sit.id) ?? launch(sit, i));
  }

  under(scene: Scene): void {
    this.drift(scene.reduced ? Number.POSITIVE_INFINITY : scene.dt);
    if (scene.view.seals < 0.01) return;
    this.pads.forEach((pad, i) => this.draw(scene, pad, i));
  }

  private drift(dt: number): void {
    const k = 1 - Math.exp(-dt / DRIFT_SECS);
    this.pads.forEach((pad, i) => {
      const [x, z] = SPOTS[i]!;
      pad.x += (x - pad.x) * k;
      pad.z += (z - pad.z) * k;
      pad.size += (pad.full - pad.size) * k;
    });
  }

  private draw(scene: Scene, pad: Pad, i: number): void {
    const { pen, view, frame, now, look } = scene;
    const water = flat(view, frame);
    const x = pad.x + Math.sin(now * 0.13 + pad.sway) * SWAY;
    const z = pad.z + Math.cos(now * 0.11 + pad.sway) * SWAY;
    const at = water(x, z);
    if (at.depth < 0.5) return;
    const scale = (frame.focal / at.depth) * pad.size;
    if (at.x + scale < 0 || at.x - scale > frame.width || at.y - scale > frame.height) return;
    const near = clamp(1.2 - at.depth / 20, 0.4, 1);
    const strength = clamp(view.seals * 1.6 - i * 0.05, 0, 1) * near;
    const ink: Tone = toneOf(this.inkOf(pad.seal.practice, look.theme));
    pen.lineCap = 'round';
    pen.strokeStyle = rgba(ink, strength);
    const thinning = 0.3 + 0.7 * slope(view, frame, at.y);
    for (const { width, paths } of pad.lines) {
      pen.lineWidth = Math.max(0.7, width * scale * thinning);
      pen.beginPath();
      for (const path of paths) {
        for (let p = 0; p < path.length; p += 2) {
          const to = water(x + path[p]! * pad.size, z + path[p + 1]! * pad.size);
          if (p === 0) pen.moveTo(to.x, to.y);
          else pen.lineTo(to.x, to.y);
        }
      }
      pen.stroke();
    }
  }
}

function launch(sit: Afloat, i: number): Pad {
  const [x, z] = SPOTS[i]!;
  const full = sizeOf(sit.seal.caption.minutes);
  return { ...sit, lines: linesOf(sit.seal), x, z, size: full, full, sway: i * 1.7 };
}

/** A floating seal's radius: larger for a longer sit, up to forty-five minutes. */
export function sizeOf(minutes: number): number {
  return LEAST_SIZE + (Math.min(minutes, GROWS_UNTIL_MINUTES) / GROWS_UNTIL_MINUTES) * GROWS_BY;
}

function linesOf(seal: Seal): Lines[] {
  const { boundary, dashes, settling } = sealUntil(seal, Number.POSITIVE_INFINITY);
  const rings = Map.groupBy(dashes, (dash) => dash.radius);
  const lines: Lines[] = [...rings.values()].map((ring) => ({
    width: ring.reduce((sum, dash) => sum + dash.width, 0) / ring.length / BOUNDARY,
    paths: ring.map((dash) => path(dash, DASH_STEP)),
  }));
  lines.push({ width: FINE_LINE, paths: [path(boundary, BOUNDARY_STEP)] });
  if (settling) {
    const [cos, sin] = [Math.cos(settling.angle) / BOUNDARY, Math.sin(settling.angle) / BOUNDARY];
    const [from, to] = [settling.inner, SETTLING_REACH];
    lines.push({ width: FINE_LINE, paths: [[cos * from, sin * from, cos * to, sin * to]] });
  }
  return lines;
}

function path({ radius, from, to }: Arc, step: number): number[] {
  const steps = Math.max(1, Math.ceil((to - from) / step));
  return Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps).flatMap((angle) => [
    (Math.cos(angle) * radius) / BOUNDARY,
    (Math.sin(angle) * radius) / BOUNDARY,
  ]);
}

/** `project` for many points of the water's surface in one frame. */
function flat(view: View, frame: Frame): (x: number, z: number) => { x: number; y: number; depth: number } {
  const { sin, cos } = tilt(view);
  const [cx, cy] = [view.cx * frame.width, view.cy * frame.height];
  return (x, z) => {
    const depth = view.dist - (z - view.tz) * cos;
    return { x: cx + (frame.focal * (x - view.tx)) / depth, y: cy + (frame.focal * (z - view.tz) * sin) / depth, depth };
  };
}

/** How steeply the water at a height on the screen is seen: 0 edge on, 1 from above. */
function slope(view: View, frame: Frame, y: number): number {
  const { sin, cos } = tilt(view);
  return Math.max(0.02, sin + ((y - view.cy * frame.height) / frame.focal) * cos);
}
