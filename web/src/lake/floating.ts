import type { Theme } from '../theme';
import type { Seal } from '../types';
import { clamp, type Frame, type Spot, tilt, type View } from './camera';
import type { Layer, Scene } from './lake';
import { rgba, type Tone, toneOf } from './looks';
import { type Arc, BOUNDARY, SETTLING_REACH, sealUntil } from './seal-geometry';
import { REVEALED } from './sit-on-water';

/** Where seals float around the stone, the newest sit's first: placed so that none covers another, and all of them show. */
const SPOTS: [number, number][] = [
  [-1.9, 0.55],
  [1.95, -0.7],
  [-1.37, -1.96],
  [1.14, -2.79],
  [3.14, -2.53],
  [-3.24, -1.53],
  [-0.3, -3.9],
  [-2.9, -4.2],
  [2.4, -5.32],
  [4.3, -4.92],
  [0.7, -7],
  [-4.9, -6.8],
  [3.6, -8.4],
  [-1.8, -8.8],
];
/** Where a sit too old to float comes up while it is looked into. */
const FAR_OFF: [number, number] = [1.4, -11];
/** A narrow screen draws them closer together. */
const NARROW = 0.7;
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

/** Where a floating seal shows on the screen: an ellipse around `x`, `y`. */
export interface Placed extends Afloat {
  x: number;
  y: number;
  rx: number;
  ry: number;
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
  /** Where it drifts to. */
  spot: [number, number];
  /** It has just left the stone, and shows whole before the others come into view. */
  leaving: boolean;
  at: { x: number; y: number; rx: number; ry: number } | null;
}

/** Past sits, floating around the stone: new ones close by, older ones toward the far shore. */
export class Floating implements Layer {
  private pads: Pad[] = [];
  /** A sit that isn't among the newest, here while it is looked into. */
  private visitor: Pad | null = null;
  private visited = false;
  private looking: string | null = null;
  /** The seal someone else draws in this frame. */
  yielded: string | null = null;

  constructor(private readonly inkOf: (practice: string, theme: Theme) => string) {}

  get afloat(): Afloat[] {
    return this.pads;
  }

  /**
   * Floats the newest of `seals`, which are given newest first; one already
   * afloat drifts to its place. The one just kept, `joining`, leaves the stone
   * for the nearest place, and the others each move out by one.
   */
  set(seals: Afloat[], joining: string | null = null): void {
    const here = new Map(this.all().map((pad) => [pad.id, pad]));
    const joins = seals[0]?.id === joining;
    this.pads = seals.slice(0, MOST_AFLOAT).map((sit, i) => {
      const spot = SPOTS[i]!;
      if (joins && i === 0) return { ...launch(sit, spot, i), x: 0, z: 0, size: REVEALED, leaving: true };
      const pad = here.get(sit.id) ?? launch(sit, SPOTS[joins ? i - 1 : i]!, i);
      return Object.assign(pad, { spot });
    });
    this.visited = true;
    if (this.visitor && this.pads.includes(this.visitor)) this.visitor = null;
  }

  /** Has one seal stay whole while the camera is down at it, bringing it here if it isn't afloat. */
  look(sit: Afloat): void {
    this.looking = sit.id;
    if (this.all().some(({ id }) => id === sit.id)) return;
    this.visitor = launch(sit, FAR_OFF, 0);
    this.visited = false;
  }

  /** Where a seal floats once it has stopped drifting, on any screen. */
  spotOf(id: string): (frame: Frame) => Spot {
    const pad = this.all().find((one) => one.id === id);
    const [x, z] = pad?.spot ?? FAR_OFF;
    return ({ wide }) => ({ x: x * (wide ? 1 : NARROW), z, size: pad?.full ?? LEAST_SIZE });
  }

  /** Where a seal is in this frame. */
  at(id: string, { frame, now }: Scene): Spot | null {
    const pad = this.all().find((one) => one.id === id);
    return pad ? spotNow(pad, frame, now) : null;
  }

  private all(): Pad[] {
    return this.visitor ? [...this.pads, this.visitor] : this.pads;
  }

  /** The seals on the screen in the last frame, newest first. */
  placed(): Placed[] {
    return this.pads.flatMap(({ id, seal, at }) => (at ? [{ id, seal, ...at }] : []));
  }

  under(scene: Scene): void {
    this.drift(scene.reduced ? Number.POSITIVE_INFINITY : scene.dt);
    const { seals, looked } = scene.view;
    if (this.visited && looked < 0.01) this.visitor = null;
    this.all().forEach((pad, i) => {
      if (seals > 0.9) pad.leaving = false;
      pad.at = null;
      if (seals > 0.01 || pad.leaving) this.draw(scene, pad, i);
    });
    this.yielded = null;
  }

  private drift(dt: number): void {
    const k = 1 - Math.exp(-dt / DRIFT_SECS);
    for (const pad of this.pads) {
      const [x, z] = pad.spot;
      pad.x += (x - pad.x) * k;
      pad.z += (z - pad.z) * k;
      pad.size += (pad.full - pad.size) * k;
    }
  }

  /** Further ones are fainter; the camera coming down to one leaves only that. */
  private strength(pad: Pad, i: number, { seals, looked }: View, near: number): number {
    if (pad.leaving) return 1;
    if (pad === this.visitor) return looked;
    const among = clamp(seals * 1.6 - i * 0.05, 0, 1) * near;
    return pad.id === this.looking ? among + (1 - among) * looked : among * (1 - looked);
  }

  private draw(scene: Scene, pad: Pad, i: number): void {
    const { pen, view, frame, now, look } = scene;
    const water = flat(view, frame);
    const { x, z } = spotNow(pad, frame, now);
    const at = water(x, z);
    if (at.depth < 0.5) return;
    const scale = (frame.focal / at.depth) * pad.size;
    if (at.x + scale < 0 || at.x - scale > frame.width || at.y - scale > frame.height) return;
    const near = clamp(1.2 - at.depth / 20, 0.4, 1);
    const tiltHere = slope(view, frame, at.y);
    pad.at = { x: at.x, y: at.y, rx: scale, ry: scale * tiltHere };
    if (pad.id === this.yielded) return;
    const strength = this.strength(pad, i, view, near);
    if (strength < 0.01) return;
    const ink: Tone = toneOf(this.inkOf(pad.seal.practice, look.theme));
    pen.lineCap = 'round';
    pen.strokeStyle = rgba(ink, strength);
    const thinning = 0.3 + 0.7 * tiltHere;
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

function spotNow({ x, z, size, sway }: Pad, { wide }: Frame, now: number): Spot {
  return { x: x * (wide ? 1 : NARROW) + Math.sin(now * 0.13 + sway) * SWAY, z: z + Math.cos(now * 0.11 + sway) * SWAY, size };
}

function launch(sit: Afloat, spot: [number, number], i: number): Pad {
  const [x, z] = spot;
  const full = sizeOf(sit.seal.caption.minutes);
  return { ...sit, lines: linesOf(sit.seal), spot, x, z, size: full, full, sway: i * 1.7, leaving: false, at: null };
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
