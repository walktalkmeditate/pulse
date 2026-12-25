import type { Theme } from '../theme';
import { clamp, project, smooth, tilt } from './camera';
import { light, stoneAt } from './figures';
import type { Layer, Scene } from './lake';
import { type LakeLook, rgba } from './looks';

/** The way in from the left, to the stone at the middle. */
const STEPS: [number, number][] = [
  [-4.6, 1.15],
  [-3.95, 1],
  [-3.3, 0.95],
  [-2.7, 0.78],
  [-2.1, 0.7],
  [-1.55, 0.5],
  [-1.02, 0.36],
  [-0.5, 0.16],
  [-0.02, 0.05],
];
const STEP_SECS = 0.74;
const LEAD_SECS = 1.2;
const WALKING_SECS = (STEPS.length - 1) * STEP_SECS;
/** Sitting down: when it begins after the last step, and how long it takes. */
const SITTING = { after: 0.3, secs: 0.85 };
const STEPPING_STONE = { rx: 0.21, rz: 0.15, height: 0.035 };
const TALL = 0.7;
const PICTURE = { width: 60, height: 96, scale: 5 };

export interface WalkDeps {
  ring(x: number, z: number): void;
  /** The pilgrim is at the stone, and sits. */
  arrived(): void;
}

/** The pilgrim walking in over the water, on stones that rise ahead of each step and sink behind it. */
export class Walk implements Layer {
  /** Seconds since the first step; not known until it's known how much of the way can be seen. */
  private gone: number | null = null;
  private start = 0;
  private stepped = -1;
  private there = false;
  private picture: { theme: Theme; image: HTMLImageElement } | null = null;

  constructor(private readonly deps: WalkDeps) {}

  /** Has the pilgrim be there already. */
  hurry(): void {
    if (this.there) return;
    this.gone = Number.POSITIVE_INFINITY;
    this.arrive();
  }

  over(scene: Scene): void {
    if (this.gone === null) {
      this.start = firstInSight(scene) * STEP_SECS;
      this.gone = this.start - LEAD_SECS;
    }
    this.gone += scene.dt;
    const gone = this.gone;
    if (gone > WALKING_SECS + SITTING.after + SITTING.secs) return;
    const along = clamp(gone / STEP_SECS, 0, STEPS.length - 1);
    const step = Math.min(STEPS.length - 2, Math.floor(along));
    if (step > this.stepped && gone > this.start) {
      this.stepped = step;
      this.deps.ring(...STEPS[step]!);
    }
    this.drawStones(scene, along, gone);
    this.drawPilgrim(scene, along, step, gone);
    if (gone > WALKING_SECS + SITTING.after) this.arrive();
  }

  private arrive(): void {
    if (this.there) return;
    this.there = true;
    this.deps.arrived();
  }

  private drawStones({ pen, view, frame, look }: Scene, along: number, gone: number): void {
    const { sin, cos } = tilt(view);
    const sinking = 1 - smooth((gone - WALKING_SECS) / (SITTING.after + SITTING.secs));
    STEPS.slice(0, -2).forEach(([x, z], n) => {
      const risen = smooth((along - n + 3) / 1.6) * (1 - smooth((along - n - 1.4) / 1.8)) * sinking;
      if (risen < 0.02) return;
      const foot = project(view, frame, x, 0, z);
      const { height, rx, rz } = STEPPING_STONE;
      pen.globalAlpha = risen;
      stoneAt(pen, { look, sin, cos, scale: frame.focal / foot.depth, x: foot.x, y: foot.y, breath: 0 }, { rx, rz, height: height * risen, seed: n + 2 });
      pen.globalAlpha = 1;
    });
  }

  private drawPilgrim({ pen, view, frame, look }: Scene, along: number, step: number, gone: number): void {
    const sitting = clamp((gone - WALKING_SECS - SITTING.after) / SITTING.secs, 0, 1);
    const image = this.pictureIn(look);
    if (sitting === 1 || !image.complete) return;
    const [[x0, z0], [x1, z1]] = [STEPS[step]!, STEPS[step + 1]!];
    const k = smooth((along - step) * 1.25);
    const lift = 0.03 + 0.02 * smooth(along - STEPS.length + 2);
    const foot = project(view, frame, x0 + (x1 - x0) * k, lift, z0 + (z1 - z0) * k);
    const scale = frame.focal / foot.depth;
    const [height, stride] = [TALL * scale, Math.sin(along * Math.PI)];
    const width = (height * PICTURE.width) / PICTURE.height;
    const low = smooth(sitting * 1.25);
    pen.save();
    pen.globalAlpha = 1 - smooth(sitting * 1.7 - 0.7);
    pen.translate(foot.x, foot.y - Math.abs(stride) * 0.025 * scale);
    pen.rotate(stride * 0.022);
    pen.scale(1 + low * 0.12, 1 - low * 0.36);
    pen.drawImage(image, -width * 0.47, -height * 0.965, width, height);
    pen.restore();
    light(pen, { x: foot.x + 0.11 * scale, y: foot.y - 0.17 * scale }, 0.34 * scale, look.lantern, 0.3 * (1 - sitting));
  }

  private pictureIn(look: LakeLook): HTMLImageElement {
    if (this.picture?.theme !== look.theme) {
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(pilgrimSvg(look))}`;
      this.picture = { theme: look.theme, image };
    }
    return this.picture!.image;
  }
}

/** The last step still off the screen: on a narrow one, most of the way in can't be seen. */
function firstInSight({ view, frame }: Scene): number {
  const seen = STEPS.findIndex(([x, z]) => project(view, frame, x, 0, z).x > 0);
  return Math.max(0, seen - 1);
}

/** The podcast's pilgrim, in this look's ink: robe, staff, hat, and a lantern in hand. */
function pilgrimSvg({ ink, paper, lantern }: LakeLook): string {
  const { width, height, scale } = PICTURE;
  const [line, flame] = [rgba(ink, 1), 'rgb(255,243,214)'];
  const stroke = (d: string, wide: number, color = line) =>
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${wide}" stroke-linecap="round"/>`;
  const fill = (d: string, color: string) => `<path d="${d}" fill="${color}"/>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="0 0 ${width} ${height}">`,
    stroke('M17 89.5 l-3 4 M34 89.5 l3 4', 1.6),
    stroke('M13 38 C 11 56, 9 76, 7 95', 1.7),
    fill('M21 33 C 18 46, 15 64, 13 86 C 20 89, 34 89, 41 86 C 39 70, 37 50, 34 33 Z', rgba(paper, 0.97)),
    fill('M21 33 C 18 46, 15 64, 13 86 C 16 87, 19 87.6, 22 87.8 C 21 70, 22 50, 24 34 Z', rgba(ink, 0.2)),
    stroke('M21 33 C 18 46, 15 64, 13 86', 2.6),
    stroke('M34.5 36 C 36.5 52, 38.5 68, 41 86', 1.1, rgba(ink, 0.75)),
    stroke('M14 86 C 22 88.5, 33 88.5, 41 86', 1.3, rgba(ink, 0.85)),
    stroke('M21.5 34.5 C 25 41, 30 41.5, 34 35', 1.8),
    stroke('M27 41 C 27.5 47, 28 52, 27.4 57', 1.4, rgba(ink, 0.7)),
    stroke('M33 34 C 37 44, 39 52, 42 60', 2.4),
    stroke('M42.5 60 L 44.3 65', 0.8),
    `<ellipse cx="44.5" cy="71.5" rx="4.6" ry="5.8" fill="${rgba(lantern, 0.95)}"/>`,
    `<ellipse cx="44.5" cy="72.4" rx="2" ry="2.8" fill="${flame}" opacity=".55"/>`,
    `<rect x="41.4" y="64.6" width="6.2" height="1.8" rx=".6" fill="${line}"/>`,
    `<rect x="41.4" y="76.6" width="6.2" height="1.6" rx=".6" fill="${line}"/>`,
    fill('M2 30 C 12 21, 24 13, 30 11 C 37 13, 48 21, 57 28 C 44 31.5, 16 32.5, 2 30 Z', line),
    stroke('M8 31 C 22 33, 40 32.6, 52 29.6', 0.7, rgba(paper, 0.35)),
    '</svg>',
  ].join('');
}
