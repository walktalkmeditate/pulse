import type { Stroke } from './types';

/** The share of the screen's height kept below the scene for its captions. */
const SCENE_HEIGHT = 0.78;
const FILL_WIDTH = 0.9;
const FILL_HEIGHT = 0.92;
const DOT_RADIUS = 0.012;
const DOT_REST: [number, number, number] = [58, 51, 44];
const DOT_PEAK: [number, number, number] = [201, 183, 156];
const BAND_STOPS = 16;

export interface Square {
  x: number;
  y: number;
  side: number;
}

export interface Look {
  ink: string;
  paper: string;
  /** How far a darkroom print has developed, from 0 to 1; none for a scene drawn whole. */
  develop: number | null;
}

/** Where a sit's scene goes on a canvas of `width` × `height`: a centered square above its captions. */
export function sceneSquare(width: number, height: number): Square {
  const room = height * SCENE_HEIGHT;
  const side = Math.min(width * FILL_WIDTH, room * FILL_HEIGHT);
  return { x: (width - side) / 2, y: (room - side) / 2, side };
}

/**
 * Paints the paper, then each stroke in the scene's square, as the CLI draws
 * them: lines stroked round at their width, dots filled, bands glowing.
 */
export function paintStrokes(
  context: CanvasRenderingContext2D,
  strokes: Stroke[],
  look: Look,
  pathOf: (d: string) => Path2D | string = (d) => new Path2D(d),
): void {
  const { width, height } = context.canvas;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
  context.fillStyle = look.paper;
  context.fillRect(0, 0, width, height);
  const { x, y, side } = sceneSquare(width, height);
  context.setTransform(side, 0, 0, side, x, y);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.strokeStyle = look.ink;
  context.fillStyle = look.ink;
  for (const stroke of strokes) {
    context.globalAlpha = look.develop === null ? stroke.alpha : developed(stroke.alpha, look.develop);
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
  context.setTransform(1, 0, 0, 1, 0, 0);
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
export function paintDot(context: CanvasRenderingContext2D, glow: number, square: Square): void {
  context.beginPath();
  context.arc(square.x + square.side / 2, square.y + square.side / 2, square.side * DOT_RADIUS, 0, Math.PI * 2);
  context.globalAlpha = 1;
  context.fillStyle = dotColor(glow);
  context.fill();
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
