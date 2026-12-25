import { clamp, smooth } from './camera';
import type { LakeLook } from './looks';
import { seeded } from './seeded';

/** How high the painted sky reaches, in the camera's focal lengths above the horizon. */
export const SKY_REACH = 0.62;
const POINTS = 129;
const OVERHANG = 40;
const SMALL = 1100;

interface Point {
  x: number;
  y: number;
}

/** A ridge; `base`, `rise` and `foldGap` are shares of the picture's height. */
interface Ridge {
  id: string;
  base: number;
  rise: number;
  peaks: number;
  lift: number;
  alpha: number;
  blur?: string;
  wash: number;
  edge: number;
  edgeWidth: number;
  folds: number;
  foldGap: number;
  trees?: number;
  /** Where along the ridge a far window is lit. */
  window?: number;
}

const RIDGES: Ridge[] = [
  { id: 'far', base: 0.88, rise: 0.4, peaks: 3, lift: 0.82, alpha: 0.17, blur: 'soft-far', wash: 30, edge: 0.3, edgeWidth: 1, folds: 1, foldGap: 0.06, window: 0.57 },
  { id: 'mid', base: 0.945, rise: 0.2, peaks: 4, lift: 0.7, alpha: 0.26, blur: 'soft-mid', wash: 22, edge: 0.5, edgeWidth: 1.2, folds: 2, foldGap: 0.03 },
  { id: 'near', base: 0.982, rise: 0.07, peaks: 5, lift: 0.45, alpha: 0.4, wash: 14, edge: 0.75, edgeWidth: 1.4, folds: 0, foldGap: 0, trees: 34 },
];

const FILTERS = [
  '<filter id="rough" x="-10%" y="-60%" width="120%" height="220%"><feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="2" seed="4" result="w"/><feDisplacementMap in="SourceGraphic" in2="w" scale="2.4" xChannelSelector="R" yChannelSelector="G"/></filter>',
  '<filter id="soft-far" color-interpolation-filters="sRGB" x="-10%" y="-60%" width="120%" height="220%"><feGaussianBlur stdDeviation="2.6"/></filter>',
  '<filter id="soft-mid" color-interpolation-filters="sRGB" x="-5%" y="-20%" width="110%" height="140%"><feGaussianBlur stdDeviation="0.9"/></filter>',
  '<filter id="wash" color-interpolation-filters="sRGB" x="-5%" y="-200%" width="110%" height="500%"><feGaussianBlur stdDeviation="9"/></filter>',
].join('');

/**
 * The far shore as one SVG whose bottom edge is the horizon: three ink-wash
 * ridges, after pilgrim-podcast's Night Road, fading into mist at the water.
 */
export function farShoreSvg(width: number, height: number, look: LakeLook): string {
  const ridges = RIDGES.map((ridge) => ridgeSvg(ridge, width, height, look)).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${FILTERS}</defs>${ridges}</svg>`;
}

function ridgeSvg(ridge: Ridge, width: number, height: number, look: LakeLook): string {
  const peaks = width < SMALL ? Math.max(2, ridge.peaks - 1) : ridge.peaks;
  const line = (seed: string, base: number, rise: number, count: number) =>
    pathOf(crest(width, base * height, rise * height, seed, count, ridge.lift));
  const points = crest(width, ridge.base * height, ridge.rise * height, `pulse-lake-${ridge.id}`, peaks, ridge.lift);
  const outline = pathOf(points);
  const shape = `${outline}L${width + OVERHANG} ${height}L${-OVERHANG} ${height}Z`;
  const top = Math.min(...points.map((point) => point.y)).toFixed(1);
  const ink = `rgb(${look.ridge.join(',')})`;
  const strength = (alpha: number) => (alpha * look.ridgeStrength).toFixed(3);
  const stroke = (d: string, wide: number, alpha: number, filter: string, dashes = '') =>
    `<path d="${d}" fill="none" stroke="${ink}" stroke-opacity="${strength(alpha)}" stroke-width="${wide}" stroke-linecap="round"${dashes} filter="url(#${filter})"/>`;
  const random = seeded(`${ridge.id}-texture`);
  const between = (low: number, high: number) => (low + random() * (high - low)).toFixed(0);

  let folds = '';
  for (let fold = 0; fold < ridge.folds; fold += 1) {
    const d = line(`${ridge.id}-fold-${fold}`, ridge.base + (fold + 1) * ridge.foldGap, ridge.rise * (0.55 - fold * 0.12), peaks + 2);
    const dashes = ` stroke-dasharray="${between(60, 150)} ${between(20, 80)} ${between(30, 150)} ${between(30, 70)}"`;
    folds += stroke(d, ridge.wash * 0.8, ridge.alpha * 0.7, 'wash') + stroke(d, ridge.edgeWidth * 0.8, ridge.alpha * 0.55, 'rough', dashes);
  }
  const { id } = ridge;
  return (
    `<defs><linearGradient id="fade-${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${top}" x2="0" y2="${height}">` +
    [0, 0.45, 1].map((at, i) => `<stop offset="${at}" stop-color="${ink}" stop-opacity="${strength(ridge.alpha * [1, 0.45, 0][i]!)}"/>`).join('') +
    `</linearGradient><clipPath id="clip-${id}"><path d="${shape}"/></clipPath></defs>` +
    `<path d="${shape}" fill="url(#fade-${id})"${ridge.blur ? ` filter="url(#${ridge.blur})"` : ''}/>` +
    `<g clip-path="url(#clip-${id})">${stroke(outline, ridge.wash, ridge.alpha * 0.9, 'wash')}${folds}</g>` +
    stroke(outline, ridge.edgeWidth, ridge.alpha * ridge.edge, 'rough') +
    trees(ridge, points, random, ink, strength) +
    farWindow(ridge, points, look)
  );
}

function trees(ridge: Ridge, points: Point[], random: () => number, ink: string, strength: (alpha: number) => string): string {
  let drawn = '';
  for (let clump = 0; clump < (ridge.trees ?? 0); clump += 1) {
    const at = points[Math.floor(4 + random() * (points.length - 8))]!;
    const count = 2 + Math.floor(random() * 4);
    for (let i = 0; i < count; i += 1) {
      const size = 3.2 + random() * 4.2;
      const x = at.x + (i - count / 2) * size * 0.7 + (random() - 0.5) * 2;
      const y = at.y + 2 + random() * 5 + Math.abs(i - count / 2) * 1.6;
      const half = size * 0.42;
      drawn += `<path d="M${x.toFixed(1)} ${(y - size * 2.2).toFixed(1)}L${(x - half).toFixed(1)} ${y.toFixed(1)}L${(x + half).toFixed(1)} ${y.toFixed(1)}Z" fill="${ink}" fill-opacity="${strength(ridge.alpha * (0.9 + random() * 0.5))}"/>`;
    }
  }
  return drawn;
}

function farWindow(ridge: Ridge, points: Point[], look: LakeLook): string {
  if (ridge.window === undefined) return '';
  const at = points[Math.floor(points.length * ridge.window)]!;
  const light = `rgb(${look.lantern.join(',')})`;
  return (
    `<circle cx="${at.x.toFixed(1)}" cy="${(at.y + 3).toFixed(1)}" r="7" fill="${light}" fill-opacity="0.35" filter="url(#soft-far)"/>` +
    `<rect x="${(at.x - 1.1).toFixed(1)}" y="${(at.y + 1.8).toFixed(1)}" width="2.2" height="2.4" fill="${light}"/>`
  );
}

/** A ridge line: midpoint displacement for its grain, soft peaks for its shape, higher to the right by `lift`. */
function crest(width: number, base: number, rise: number, seed: string, peakCount: number, lift: number): Point[] {
  const random = seeded(seed);
  const grain = new Array<number>(POINTS).fill(0);
  grain[0] = random();
  grain[POINTS - 1] = random();
  for (let step = POINTS - 1, scale = 1; step > 1; step /= 2, scale *= 0.66) {
    const half = step / 2;
    for (let i = half; i < POINTS; i += step) grain[i] = (grain[i - half]! + grain[i + half]!) / 2 + (random() - 0.5) * scale;
  }
  const spread = width / peakCount;
  const peaks = Array.from({ length: peakCount }, (_, i) => ({
    x: (i + 0.2 + random() * 0.6) * spread,
    height: 0.4 + random() * 0.6,
    left: spread * (0.3 + random() * 0.4),
    right: spread * (0.3 + random() * 0.4),
  }));
  return grain.map((rough, i) => {
    const x = -OVERHANG + (i / (POINTS - 1)) * (width + 2 * OVERHANG);
    let sum = Math.exp(0.7);
    for (const peak of peaks) {
      const d = (x - peak.x) / (x < peak.x ? peak.left : peak.right);
      sum += Math.exp((7 * peak.height) / (1 + d * d * 1.6));
    }
    const reach = 1 - lift + lift * 1.9 * smooth(clamp((x / width - 0.3) / 0.7, 0, 1));
    return { x, y: base - rise * reach * ((Math.log(sum) / 7) * 0.8 + (rough - 0.5) * 0.46) };
  });
}

function pathOf(points: Point[]): string {
  const [first, ...rest] = points as [Point, ...Point[]];
  let d = `M${first.x.toFixed(1)} ${first.y.toFixed(1)}`;
  for (let i = 0; i < rest.length - 1; i += 1) {
    const [at, next] = [rest[i]!, rest[i + 1]!];
    d += `Q${at.x.toFixed(1)} ${at.y.toFixed(1)} ${((at.x + next.x) / 2).toFixed(1)} ${((at.y + next.y) / 2).toFixed(1)}`;
  }
  return d;
}
