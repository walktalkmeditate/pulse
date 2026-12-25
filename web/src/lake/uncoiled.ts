import { CURVE_STEPS, type HeartPoint, heartCurve } from '../heart-curve';
import { VERMILION } from '../mark';
import type { Theme } from '../theme';
import type { Opened, Seal } from '../types';
import { type Frame, project, smooth, type Spot, type View } from './camera';
import { light } from './figures';
import type { Floating } from './floating';
import type { Layer, Scene } from './lake';
import { rgba, type Tone, toneOf } from './looks';
import { angleOf, BOUNDARY, ringOf, ringRadius, START_GAP, widthOf } from './seal-geometry';

const DOWN = 0.92;
const OPENING_SECS = 2.6;
const FOLDING_SECS = 0.9;
/** The last minute leaves its ring this much later than the first. */
const IN_TURN = 0.7;
const HEART_FROM = 0.42;
const LEAST_BPM_SPAN = 8;
const DASH = { perWidth: 640, widest: 11, closest: 14, stepsARing: 40 };
const DOT = { off: 0.02, lift: 900, size: 4.5 };
const TICK_PX = 17;
/** What the line of time keeps clear of: the page's header, and the words beneath it. */
const GAPS = { header: 62, words: 32 };
const UNSUNG = 0.3;
const TURN = Math.PI * 2;

type Pen = CanvasRenderingContext2D;

/** Where a sit's line of time lies on the screen: its breath at one height, and its heart in a band above. */
export interface Strip {
  left: number;
  right: number;
  heart: { top: number; bottom: number };
  breath: number;
}

/** Lays it out on a screen whose words begin `room` pixels down: on a short one it draws together to stay above them. */
export function stripOf({ width, height, wide }: Frame, room = Number.POSITIVE_INFINITY): Strip {
  const side = wide ? 0.11 * width : 24;
  const [above, below, line] = wide ? [0.17, 0.44, 0.54] : [0.16, 0.38, 0.46];
  const breath = Math.min(line * height, room - GAPS.words);
  const top = Math.max(GAPS.header, (above / line) * breath);
  const bottom = top + (breath - top) * ((below - above) / (line - above));
  return { left: side, right: width - side, heart: { top, bottom }, breath };
}

interface Moment {
  x: number;
  y: number;
  /** How far it is from its ring to the line, from 0 to 1. */
  k: number;
}

/**
 * Where a moment of a sit shows while its seal is `open`, from 0, coiled on the
 * water, to 1, one line across the screen. `off` is how far outside its ring
 * it is drawn, in the seal's unit square.
 */
export function unrolled(
  seal: Seal,
  spot: Spot,
  { view, frame }: { view: View; frame: Frame },
  strip: Strip,
  open: number,
  duration: number,
): (ring: number, t: number, off: number) => Moment {
  return (ring, t, off) => {
    const share = t / duration;
    const k = smooth(open * (1 + IN_TURN) - share * IN_TURN);
    const angle = angleOf(seal, ring, t);
    const reach = ((ringRadius(seal, ring) + off) / BOUNDARY) * spot.size;
    const coiled = project(view, frame, spot.x + Math.cos(angle) * reach, 0, spot.z + Math.sin(angle) * reach);
    const [x, y] = [strip.left + share * (strip.right - strip.left), strip.breath - off * DOT.lift];
    return { x: coiled.x + (x - coiled.x) * k, y: coiled.y + (y - coiled.y) * k, k };
  };
}

export interface UncoiledDeps {
  id: string;
  floating: Pick<Floating, 'at' | 'yielded'>;
  inkOf(practice: string, theme: Theme): string;
}

/** A floating seal whose rings open into one line of time, with the heart above it. */
export class Uncoiled implements Layer {
  /** How far it has opened, from 0 to 1. */
  open = 0;
  /** Seconds into the sit to point out. */
  moment: number | null = null;
  /** Seconds into the sit its song has come, while it plays. */
  sung: number | null = null;
  /** How far down the screen the words beneath it begin, in pixels. */
  room = Number.POSITIVE_INFINITY;
  private readonly curve: (HeartPoint | null)[];
  private readonly duration: number;
  private folding = false;

  constructor(
    private readonly sit: Opened,
    private readonly deps: UncoiledDeps,
  ) {
    this.duration = Math.max(1, sit.reading.duration);
    this.curve = heartCurve(sit.reading);
  }

  /** Whether any of the heart was heard. */
  get heard(): boolean {
    return this.curve.some((point) => point !== null);
  }

  /** The heart around a moment of the sit; null where none was heard. */
  heartAt(t: number): HeartPoint | null {
    const step = Math.round((t / this.duration) * CURVE_STEPS);
    return this.curve[Math.min(Math.max(step, 0), CURVE_STEPS)]!;
  }

  strip(frame: Frame): Strip {
    return stripOf(frame, this.room);
  }

  /** Coils it again, as the camera leaves. */
  fold(): void {
    this.folding = true;
  }

  under({ view, dt, reduced }: Scene): void {
    if (this.folding) this.open = reduced ? 0 : Math.max(0, this.open - dt / FOLDING_SECS);
    else if (this.open > 0 || view.looked >= DOWN) this.open = reduced ? 1 : Math.min(1, this.open + dt / OPENING_SECS);
    if (this.open > 0) this.deps.floating.yielded = this.deps.id;
  }

  over(scene: Scene): void {
    const spot = this.open > 0 && this.deps.floating.at(this.deps.id, scene);
    if (!spot) return;
    const { pen, look } = scene;
    const ink = toneOf(this.deps.inkOf(this.sit.seal.practice, look.theme));
    this.drawBoundary(scene, spot, ink);
    this.drawBreath(scene, spot, ink);
    this.drawHeart(scene, ink);
    if (this.open === 1) this.drawMoment(scene);
    pen.lineCap = 'round';
  }

  private drawBoundary({ pen, view, frame }: Scene, { x, z, size }: Spot, ink: Tone): void {
    const left = 1 - smooth(this.open * 2.4);
    if (left < 0.01) return;
    const { startAngle } = this.sit.seal;
    const [from, to] = [startAngle + START_GAP, startAngle + TURN - START_GAP];
    pen.strokeStyle = rgba(ink, 0.8 * left);
    pen.lineWidth = 2;
    pen.beginPath();
    for (let i = 0; i <= 80; i += 1) {
      const angle = from + ((to - from) * i) / 80;
      const at = project(view, frame, x + Math.cos(angle) * size, 0, z + Math.sin(angle) * size);
      if (i === 0) pen.moveTo(at.x, at.y);
      else pen.lineTo(at.x, at.y);
    }
    pen.stroke();
  }

  private drawBreath(scene: Scene, spot: Spot, ink: Tone): void {
    const { pen, view, frame } = scene;
    const { seal } = this.sit;
    const strip = this.strip(frame);
    const point = unrolled(seal, spot, scene, strip, this.open, this.duration);
    const scale = ((frame.focal / view.dist) * spot.size) / BOUNDARY;
    const crowded = (strip.right - strip.left) / Math.max(1, seal.marks.length) < DASH.closest;
    for (const mark of seal.marks) {
      const width = widthOf(seal, mark);
      const steps = Math.max(1, Math.ceil(((mark.end - mark.start) / seal.ringSecs) * DASH.stepsARing));
      const start = point(mark.ring, mark.start, 0);
      const [coiled, flat] = [width * scale, Math.min(DASH.widest, width * DASH.perWidth)];
      pen.strokeStyle = rgba(ink, (mark.stroke === 'inStep' ? 1 : 0.6) * this.lit(mark.start));
      pen.lineWidth = Math.max(1, coiled + (flat - coiled) * start.k);
      pen.lineCap = crowded && start.k > 0.6 ? 'butt' : 'round';
      pen.beginPath();
      pen.moveTo(start.x, start.y);
      for (let i = 1; i <= steps; i += 1) {
        const at = point(mark.ring, mark.start + ((mark.end - mark.start) * i) / steps, 0);
        pen.lineTo(at.x, at.y);
      }
      pen.stroke();
    }
    for (const t of seal.movements) {
      const at = point(ringOf(seal, t), t, DOT.off);
      pen.fillStyle = rgba(ink, 0.95 * this.lit(t));
      pen.beginPath();
      pen.arc(at.x, at.y, DOT.size, 0, TURN);
      pen.fill();
    }
  }

  /** What the song has yet to come to is fainter. */
  private lit(t: number): number {
    return this.sung === null || t <= this.sung ? 1 : UNSUNG;
  }

  /** The heart, written once the rings have opened: its average, in a band as wide as each breath swayed it. */
  private drawHeart({ pen, frame, look }: Scene, ink: Tone): void {
    const written = smooth((this.open - HEART_FROM) / (1 - HEART_FROM));
    const shown = this.curve.slice(0, Math.floor(written * CURVE_STEPS) + 1);
    if (written === 0) return;
    const [x, y] = [this.across(frame), this.height(frame)];
    for (const run of runsOf(shown)) {
      pen.fillStyle = rgba(ink, 0.24);
      pen.beginPath();
      for (const { step, high } of run) pen.lineTo(x(step), y(high));
      for (const { step, low } of [...run].reverse()) pen.lineTo(x(step), y(low));
      pen.closePath();
      pen.fill();
      pen.strokeStyle = rgba(ink, 0.95);
      pen.lineWidth = 2;
      pen.lineJoin = 'round';
      pen.beginPath();
      for (const { step, mean } of run) pen.lineTo(x(step), y(mean));
      pen.stroke();
    }
    const { settling } = this.sit.seal;
    const settled = settling === null ? null : this.heartAt(settling);
    if (settling === null || !settled) return;
    const at = (settling / this.duration) * CURVE_STEPS;
    drawTick(pen, x(at), y(settled.mean), toneOf(VERMILION[look.theme]), 0.95 * smooth((written - settling / this.duration) * 5));
  }

  private drawMoment({ pen, frame, look }: Scene): void {
    const t = this.sung ?? this.moment;
    if (t === null) return;
    const strip = this.strip(frame);
    const x = this.across(frame)((t / this.duration) * CURVE_STEPS);
    pen.strokeStyle = rgba(look.ink, 0.3);
    pen.lineWidth = 1;
    pen.beginPath();
    pen.moveTo(x, strip.heart.top - 14);
    pen.lineTo(x, strip.breath + 18);
    pen.stroke();
    const heart = this.heartAt(t);
    if (heart) light(pen, { x, y: this.height(frame)(heart.mean) }, 26, look.lantern, 0.8);
  }

  private across(frame: Frame): (step: number) => number {
    const { left, right } = this.strip(frame);
    return (step) => left + ((right - left) * step) / CURVE_STEPS;
  }

  private height(frame: Frame): (bpm: number) => number {
    const { top, bottom } = this.strip(frame).heart;
    const points = this.curve.filter((point) => point !== null);
    const low = points.reduce((least, point) => Math.min(least, point.low), Number.POSITIVE_INFINITY);
    const high = points.reduce((most, point) => Math.max(most, point.high), Number.NEGATIVE_INFINITY);
    return (bpm) => bottom + ((top - bottom) * (bpm - low)) / Math.max(LEAST_BPM_SPAN, high - low);
  }
}

interface Step extends HeartPoint {
  step: number;
}

/** The stretches of the curve between what wasn't heard. */
function runsOf(curve: (HeartPoint | null)[]): Step[][] {
  const runs: Step[][] = [[]];
  curve.forEach((point, step) => {
    if (point) runs.at(-1)!.push({ ...point, step });
    else if (runs.at(-1)!.length > 0) runs.push([]);
  });
  return runs.filter((run) => run.length > 1);
}

function drawTick(pen: Pen, x: number, y: number, tone: Tone, alpha: number): void {
  pen.strokeStyle = rgba(tone, alpha);
  pen.lineWidth = 2.5;
  pen.beginPath();
  pen.moveTo(x, y - TICK_PX);
  pen.lineTo(x, y + TICK_PX);
  pen.stroke();
}
