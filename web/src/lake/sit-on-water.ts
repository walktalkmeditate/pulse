import { paintDot, paintStrokes, type Placed } from '../painter';
import type { Theme } from '../theme';
import type { Stroke } from '../types';
import { smooth, tilt } from './camera';
import { type Layer, type Scene, toward } from './lake';
import { rgba, type Tone } from './looks';
import { BOUNDARY } from './seal-geometry';

/** How much of its square the core gives the seal while a sit is under way; its reveal grows it to the whole. */
const LIVE_SCALE = 0.64;
/** The core's unit square on the lake: the live seal's rim lies one unit from the stone. */
const SQUARE = 1 / (LIVE_SCALE * BOUNDARY);
/** The radius the reveal leaves the finished seal, in lake units. */
export const REVEALED = 1 / LIVE_SCALE;
const DARK: Tone = [7, 9, 12];
const DARKENS_SECS = 1.2;
const LIGHTENS_SECS = 3.2;
const FADES_SECS = 0.6;

/** What the core shows of a sit at one moment. */
export interface SitPicture {
  practice: string;
  strokes: Stroke[];
  /** How far a darkroom print has developed; null for a scene drawn whole. */
  develop: number | null;
  /** Darkroom's dot, while the dark covers the lake; null when it doesn't. */
  glow: number | null;
}

/** A sit as the core draws it, laid flat on the water around the stone, and the dark that can cover it all. */
export class SitOnWater implements Layer {
  private picture: SitPicture | null = null;
  private strength = 0;
  private dark = 0;
  private letGo = false;

  constructor(private readonly inkOf: (practice: string, theme: Theme) => string) {}

  /** Shows a moment of a sit; null lets what is there fade into the water. */
  show(picture: SitPicture | null): void {
    this.letGo = picture === null;
    if (picture) [this.picture, this.strength] = [picture, 1];
  }

  /** Gives way at once to the seal now floating where this one was. */
  handOver(): void {
    [this.picture, this.strength] = [null, 0];
  }

  covers(): boolean {
    return this.dark === 1;
  }

  under(scene: Scene): void {
    if (this.letGo) this.strength = toward(this.strength, 0, scene.dt / FADES_SECS);
    if (this.strength === 0) this.picture = null;
    if (!this.picture) return;
    const { practice, strokes, develop } = this.picture;
    const ink = this.inkOf(practice, scene.look.theme);
    paintStrokes(scene.pen, strokes, { ink, develop, strength: smooth(this.strength) }, placed(scene));
  }

  over(scene: Scene): void {
    const glow = this.picture?.glow ?? null;
    const covered = glow !== null && !this.letGo;
    this.dark = toward(this.dark, covered ? 1 : 0, scene.dt / (covered ? DARKENS_SECS : LIGHTENS_SECS));
    if (this.dark === 0) return;
    const { pen, frame } = scene;
    pen.fillStyle = rgba(DARK, this.dark);
    pen.fillRect(0, 0, frame.width, frame.height);
    if (glow !== null) paintDot(pen, glow, this.dark, placed(scene));
  }
}

function placed({ view, frame }: Scene): Placed {
  return {
    x: view.cx * frame.width,
    y: view.cy * frame.height,
    side: (SQUARE * frame.focal) / view.dist,
    tilt: tilt(view).sin,
  };
}
