import type { Stroke } from './types';

const DOT_RADIUS = 0.012;
const DOT_REST: [number, number, number] = [58, 51, 44];
const DOT_PEAK: [number, number, number] = [201, 183, 156];
const BAND_STOPS = 16;

/** Where a scene's unit square lies: around `x`, `y`, `side` wide, and as tall as `tilt` lets it look. */
export interface Placed {
  x: number;
  y: number;
  side: number;
  /** 1 seen from straight above, toward 0 seen edge on. */
  tilt: number;
}

export interface Look {
  ink: string;
  /** How far a darkroom print has developed, from 0 to 1; none for a scene drawn whole. */
  develop: number | null;
  /** From 1 down to 0 as the scene is let go. */
  strength: number;
}

/** Paints each stroke in its place, as the CLI draws them: lines stroked round at their width, dots filled, bands glowing. */
export function paintStrokes(
  context: CanvasRenderingContext2D,
  strokes: Stroke[],
  look: Look,
  { x, y, side, tilt }: Placed,
  pathOf: (d: string) => Path2D | string = (d) => new Path2D(d),
): void {
  context.save();
  context.transform(side, 0, 0, side * tilt, x - side / 2, y - (side * tilt) / 2);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.strokeStyle = look.ink;
  context.fillStyle = look.ink;
  for (const stroke of strokes) {
    context.globalAlpha = look.strength * (look.develop === null ? stroke.alpha : developed(stroke.alpha, look.develop));
    if (stroke.band) {
      paintBand(context, stroke.band, look.ink);
      continue;
    }
    const path = pathOf(stroke.d) as Path2D;
    if (stroke.fill) {
      context.fill(path, stroke.fill);
    } else {
      context.lineWidth = stroke.width;
      context.stroke(path);
    }
  }
  context.restore();
}

/** A band between `inner` and `outer`, strongest midway and fading to both edges along the CLI's smoothstep. */
function paintBand(context: CanvasRenderingContext2D, [inner, outer]: [number, number], ink: string): void {
  const glow = context.createRadialGradient(0.5, 0.5, inner, 0.5, 0.5, outer);
  for (let i = 0; i <= BAND_STOPS; i += 1) {
    const t = i / BAND_STOPS;
    glow.addColorStop(t, withAlpha(ink, smoothstep(1 - Math.abs(t - 0.5) * 2)));
  }
  context.beginPath();
  context.arc(0.5, 0.5, outer, 0, Math.PI * 2);
  context.fillStyle = glow;
  context.fill();
  context.fillStyle = ink;
}

function smoothstep(x: number): number {
  const t = Math.min(Math.max(x, 0), 1);
  return t * t * (3 - 2 * t);
}

/** `#rrggbb` as `rgba(…)` at `alpha`. */
function withAlpha(hex: string, alpha: number): string {
  const channel = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16);
  return `rgba(${channel(1)}, ${channel(3)}, ${channel(5)}, ${Number(alpha.toFixed(3))})`;
}

/** How strongly a mark of `alpha` shows `t` of the way through developing: the strongest marks first, as the CLI develops. */
export function developed(alpha: number, t: number): number {
  const progress = Math.min(Math.max(t, 0), 1);
  return alpha * Math.min(Math.max((1.6 * progress - (1 - alpha)) / 0.6, 0), 1);
}

/** Darkroom's faint dot at the scene's center, brighter as `glow` nears a beat. */
export function paintDot(context: CanvasRenderingContext2D, glow: number, strength: number, { x, y, side }: Placed): void {
  context.beginPath();
  context.arc(x, y, side * DOT_RADIUS, 0, Math.PI * 2);
  context.globalAlpha = strength;
  context.fillStyle = dotColor(glow);
  context.fill();
  context.globalAlpha = 1;
}

/** The dot's color from rest to its peak, as the CLI mixes it. */
export function dotColor(glow: number): string {
  const t = Math.min(Math.max(glow, 0), 1);
  const channel = (i: number) => {
    const rest = DOT_REST[i] ?? 0;
    return Math.round(rest + ((DOT_PEAK[i] ?? 0) - rest) * t)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}
