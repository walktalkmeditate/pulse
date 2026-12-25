/** Straight down, a hair short of it so the horizon stays defined. */
const OVERHEAD = 89.9;
const REST_SHARE = 0.12;
const TURNS_FIRST = 0.35;

/** Where the camera is, and how much of each thing on the water shows, from 0 to 1. */
export interface View {
  /** Degrees below level. */
  pitch: number;
  dist: number;
  /** Where the stone sits on the screen, as shares of its width and height. */
  cx: number;
  cy: number;
  /** The point of water the camera looks at. */
  tx: number;
  tz: number;
  seal: number;
  corona: number;
  seals: number;
  dawn: number;
  sitter: number;
  minute: number;
  /** How far the camera has come down to look into one floating seal. */
  looked: number;
}

export interface Frame {
  width: number;
  height: number;
  /** The words go beside the seal; otherwise beneath it. */
  wide: boolean;
  focal: number;
}

export type Place =
  | 'arrival'
  | 'bell'
  | 'breath'
  | 'settling'
  | 'moving'
  | 'inStep'
  | 'close'
  | 'gather'
  | 'end'
  | 'home'
  | 'choose'
  | 'sit'
  | 'note'
  | 'minute';

/** A round of water with a seal on it: its middle and its radius. */
export interface Spot {
  x: number;
  z: number;
  size: number;
}

/** A scroll position: `at` of the way from one place to the next. */
export interface ScrollMix {
  from: Place;
  to: Place;
  at: number;
}

interface Stand extends Omit<View, 'cx' | 'cy'> {
  cx: number;
  cy: number;
  /** `cy` on a screen where the words go beneath. */
  tall: number;
}

const REST = { tx: 0, tz: 0, seal: 1, corona: 0, seals: 0, dawn: 0, sitter: 1, minute: 0, looked: 0 };
const ABOVE = { ...REST, pitch: OVERHEAD, dist: 3.6, cx: 0.67, cy: 0.5, tall: 0.33, corona: 1 };

const STANDS: Record<Place, Stand> = {
  arrival: { ...REST, pitch: 8.5, dist: 3.5, cx: 0.67, cy: 0.755, tall: 0.77 },
  bell: { ...REST, pitch: 34, dist: 3.4, cx: 0.67, cy: 0.56, tall: 0.36, corona: 0.5 },
  breath: ABOVE,
  settling: ABOVE,
  moving: ABOVE,
  inStep: ABOVE,
  close: { ...ABOVE, dist: 3.1, corona: 0, dawn: 0.1 },
  gather: { ...REST, pitch: 16.5, dist: 5.2, cx: 0.6, cy: 0.79, tall: 0.7, seals: 1, dawn: 0.55 },
  end: { ...REST, pitch: 10, dist: 6.4, cx: 0.7, cy: 0.56, tall: 0.41, seals: 1, dawn: 1 },
  home: { ...REST, pitch: 11.5, dist: 4.7, cx: 0.64, cy: 0.8, tall: 0.74, seal: 0, seals: 1, sitter: 0, dawn: 0.12 },
  choose: { ...REST, pitch: 12, dist: 3.7, cx: 0.7, cy: 0.8, tall: 0.8, seal: 0 },
  sit: { ...REST, pitch: OVERHEAD, dist: 4, cx: 0.5, cy: 0.475, tall: 0.46, seal: 0 },
  note: { ...REST, pitch: OVERHEAD, dist: 6.2, cx: 0.5, cy: 0.37, tall: 0.36, seal: 0 },
  minute: { ...REST, pitch: OVERHEAD, dist: 4.1, cx: 0.5, cy: 0.41, tall: 0.41, seal: 0, minute: 1 },
};

export function frameOf(width: number, height: number): Frame {
  const wide = width >= 820 && width > height;
  const focal = wide ? Math.min(1.2 * height, 0.85 * width) : Math.min(0.65 * height, 1.23 * width);
  return { width, height, wide, focal };
}

export function viewAt(place: Place, frame: Frame): View {
  const { tall, ...stand } = STANDS[place];
  return frame.wide ? stand : { ...stand, cx: 0.5, cy: tall };
}

export function mixViews(from: View, to: View, k: number): View {
  if (k <= 0) return from;
  if (k >= 1) return to;
  const mixed = { ...from };
  for (const key of Object.keys(from) as (keyof View)[]) mixed[key] = from[key] + (to[key] - from[key]) * k;
  return mixed;
}

/** The view straight down on a floating seal, with room beneath it for words. */
export function viewOver({ x, z, size }: Spot, frame: Frame): View {
  const { width, height, wide, focal } = frame;
  const radius = wide ? 0.29 * height : Math.min(0.4 * width, 0.27 * height);
  const over = { pitch: OVERHEAD, dist: (size * focal) / radius, cx: 0.5, cy: wide ? 0.38 : 0.36 };
  return { ...REST, ...over, tx: x, tz: z, seal: 0, seals: 1, looked: 1 };
}

/**
 * Eases between views. On the way down to a seal the camera turns before it
 * sinks, and on the way up it rises before it turns back, so the far shore
 * never sweeps past.
 */
export function swoop(from: View, to: View, k: number): View {
  const eased = mixViews(from, to, smooth(k));
  if (k <= 0 || k >= 1) return eased;
  const sinks = to.looked - from.looked;
  const turned = smooth(k * (1 + TURNS_FIRST * Math.abs(sinks)) - (sinks < 0 ? -TURNS_FIRST * sinks : 0));
  return { ...eased, pitch: from.pitch + (to.pitch - from.pitch) * turned };
}

/** The view for a scroll position: it rests at each place, then moves on; with reduced motion it steps. */
export function between({ from, to, at }: ScrollMix, frame: Frame, reduced: boolean): View {
  const k = reduced ? Math.round(at) : smooth((at - REST_SHARE) / (1 - 2 * REST_SHARE));
  return mixViews(viewAt(from, frame), viewAt(to, frame), k);
}

export function smooth(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

export function clamp(x: number, low: number, high: number): number {
  return Math.min(Math.max(x, low), high);
}

/** The sine and cosine of the camera's pitch. */
export function tilt(view: View): { sin: number; cos: number } {
  const angle = (view.pitch * Math.PI) / 180;
  return { sin: Math.sin(angle), cos: Math.cos(angle) };
}

/** Where a point `y` above the water shows on the screen, and how far it is from the camera. */
export function project(view: View, frame: Frame, x: number, y: number, z: number): { x: number; y: number; depth: number } {
  const { sin, cos } = tilt(view);
  const [dx, dz] = [x - view.tx, z - view.tz];
  const depth = view.dist - y * sin - dz * cos;
  return {
    x: view.cx * frame.width + (frame.focal * dx) / depth,
    y: view.cy * frame.height - (frame.focal * (y * cos - dz * sin)) / depth,
    depth,
  };
}

/** The point of water under a point on the screen; nothing at or above the horizon. */
export function onWater(view: View, frame: Frame, px: number, py: number): { x: number; z: number } | null {
  const { sin, cos } = tilt(view);
  const across = (px - view.cx * frame.width) / frame.focal;
  const up = (view.cy * frame.height - py) / frame.focal;
  const fall = sin - up * cos;
  if (fall < 0.004) return null;
  const t = (view.dist * sin) / fall;
  return { x: view.tx + t * across, z: view.tz + view.dist * cos - t * (cos + up * sin) };
}
