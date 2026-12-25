import type { Beat, Seal } from '../types';
import { clamp, project, tilt } from './camera';
import type { Layer, Scene } from './lake';
import { rgba, type Tone, toneOf } from './looks';
import { type Arc, BOUNDARY, type Dash, SETTLING_REACH, sealUntil } from './seal-geometry';

/** A unit of the lake in the seal's unit square: its outer ring lies one unit from the stone. */
export const SEAL_UNITS = 1 / BOUNDARY;
const CORONA_BEATS = 96;
const LEAST_SPREAD_MS = 25;
const TURN = Math.PI * 2;
/** Half a dash's round end, as points along and across it. */
const ROUND_END: [number, number][] = [
  [-1, 0],
  [-0.8, 0.6],
  [-0.4, 0.92],
  [0, 1],
];

interface Shown {
  seal: Seal;
  beats: Beat[];
  /** Seconds into the sit. */
  until: number;
}

/** A seal written on the water around the stone, bent as rings pass through it, with its corona. */
export class SealOnWater implements Layer {
  private shown: Shown | null = null;
  private beatAt = Number.NEGATIVE_INFINITY;

  /** `inkOf` gives a practice's ink on the page's theme, as `#rrggbb`. */
  constructor(private readonly inkOf: (practice: string, theme: 'light' | 'dark') => string) {}

  set(shown: Shown | null): void {
    this.shown = shown;
  }

  /** Lifts the corona for a heartbeat at the lake's time `now`. */
  beat(now: number): void {
    this.beatAt = now;
  }

  under(scene: Scene): void {
    if (!this.shown) return;
    const ink = toneOf(this.inkOf(this.shown.seal.practice, scene.look.theme));
    if (scene.view.seal > 0.01) drawSeal(scene, this.shown.seal, this.shown.until, ink, scene.view.seal);
    if (scene.view.corona > 0.01) this.drawCorona(scene, this.shown, ink);
  }

  /** The last 96 heartbeats, newest at the top, each longer where the gap before it was. */
  private drawCorona(scene: Scene, { beats, until }: Shown, ink: Tone): void {
    const { pen, view, frame, now, breath } = scene;
    const last = beats.findLastIndex((beat) => beat.at <= until);
    const recent = beats.slice(Math.max(0, last - CORONA_BEATS + 1), last + 1).reverse();
    if (recent.length < 2) return;
    const mean = recent.reduce((sum, beat) => sum + beat.rrMs, 0) / recent.length;
    const spread = Math.max(LEAST_SPREAD_MS, ...recent.map((beat) => Math.abs(beat.rrMs - mean)));
    const lift = Math.exp(-(now - this.beatAt) / 0.3) * 0.025;
    const base = BOUNDARY + 0.044 + 0.02 * breath;
    pen.lineCap = 'round';
    pen.lineWidth = Math.max(1, (frame.focal / view.dist) * 0.006);
    recent.forEach((beat, i) => {
      const age = i / CORONA_BEATS;
      const angle = -Math.PI / 2 + age * TURN;
      const length = 0.016 + 0.07 * (0.5 + (0.5 * (beat.rrMs - mean)) / spread) + lift * (1 - age);
      const [from, to] = [onRing(scene, base, angle), onRing(scene, base + length, angle)];
      pen.strokeStyle = rgba(ink, (0.16 + 0.42 * (1 - age)) * view.corona);
      pen.beginPath();
      pen.moveTo(from.x, from.y);
      pen.lineTo(to.x, to.y);
      pen.stroke();
    });
  }
}

export function drawSeal(scene: Scene, seal: Seal, until: number, ink: Tone, alpha: number): void {
  const { pen, view, frame } = scene;
  const scale = frame.focal / view.dist;
  const { boundary, guides, dashes, settling, movements } = sealUntil(seal, until);
  pen.lineCap = 'round';
  pen.strokeStyle = rgba(ink, 0.8 * alpha);
  pen.lineWidth = Math.max(0.8, 0.0068 * scale);
  pen.beginPath();
  traceArc(scene, boundary);
  pen.stroke();
  pen.strokeStyle = rgba(ink, 0.16 * alpha);
  pen.lineWidth = 1;
  pen.beginPath();
  for (const guide of guides) traceArc(scene, guide);
  pen.stroke();
  for (const bold of [false, true]) {
    pen.fillStyle = rgba(ink, (bold ? 1 : 0.72) * alpha);
    pen.beginPath();
    for (const dash of dashes) if (dash.bold === bold) traceDash(scene, dash);
    pen.fill();
  }
  if (settling) {
    const from = onRing(scene, settling.inner, settling.angle);
    const to = onRing(scene, settling.inner + (SETTLING_REACH - settling.inner) * settling.drawn, settling.angle);
    pen.strokeStyle = rgba(ink, 0.85 * alpha);
    pen.lineWidth = Math.max(1, scale * 0.0075);
    pen.beginPath();
    pen.moveTo(from.x, from.y);
    pen.lineTo(to.x, to.y);
    pen.stroke();
  }
  const { sin } = tilt(view);
  for (const { radius, angle } of movements) {
    const at = onRing(scene, radius, angle);
    const size = (0.0085 * SEAL_UNITS * frame.focal) / at.depth;
    pen.fillStyle = rgba(ink, 0.9 * alpha);
    pen.beginPath();
    pen.ellipse(at.x, at.y, size, Math.max(0.8, size * sin), 0, 0, TURN);
    pen.fill();
  }
}

/** Where a point of the seal shows: a little wavering as if by hand, and pushed by passing rings. */
function onRing(scene: Scene, radius: number, angle: number): { x: number; y: number; depth: number } {
  const waver = 0.0017 * (Math.sin(angle * 5 + radius * 40) * 0.6 + Math.sin(angle * 11 + radius * 90) * 0.4);
  const r = (radius + waver) * SEAL_UNITS;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const pushed = r + scene.rings.shift(r, cos * r, sin * r);
  return project(scene.view, scene.frame, cos * pushed, 0, sin * pushed);
}

export function traceArc(scene: Scene, { radius, from, to }: Arc): void {
  const steps = Math.max(2, Math.ceil((to - from) / 0.06));
  for (let i = 0; i <= steps; i += 1) {
    const at = onRing(scene, radius, from + ((to - from) * i) / steps);
    if (i === 0) scene.pen.moveTo(at.x, at.y);
    else scene.pen.lineTo(at.x, at.y);
  }
}

/** A dash as the core draws it, with round ends, laid flat on the water so it narrows with distance. */
export function traceDash(scene: Scene, { radius, from, to, width }: Omit<Dash, 'bold'>): void {
  const half = width / 2;
  const middle = Math.max(1, Math.ceil((to - from) / 0.08));
  const edge: [number, number][] = ROUND_END.map(([along, across]) => [from + (along * half) / radius, across * half]);
  for (let i = 1; i < middle; i += 1) edge.push([from + ((to - from) * i) / middle, half]);
  for (const [along, across] of [...ROUND_END].reverse()) edge.push([to - (along * half) / radius, across * half]);
  edge.forEach(([angle, across], i) => {
    const at = onRing(scene, radius + across, angle);
    if (i === 0) scene.pen.moveTo(at.x, at.y);
    else scene.pen.lineTo(at.x, at.y);
  });
  for (const [angle, across] of edge.slice(1, -1).reverse()) {
    const at = onRing(scene, radius - across, angle);
    scene.pen.lineTo(at.x, at.y);
  }
  scene.pen.closePath();
}

/** The breath's fullness `t` seconds into a sit: up through the in-breath, down until the next. */
export function breathAt(breaths: { start: number; inhale: number }[], t: number): number {
  const now = breaths.findLastIndex((breath) => breath.start <= t);
  const breath = breaths[now];
  if (!breath) return 0.5;
  const into = t - breath.start;
  if (into < breath.inhale) return 0.5 - 0.5 * Math.cos((Math.PI * into) / breath.inhale);
  const next = breaths[now + 1];
  if (!next) return 0;
  return 0.5 + 0.5 * Math.cos(Math.PI * clamp((into - breath.inhale) / (next.start - breath.start - breath.inhale), 0, 1));
}
