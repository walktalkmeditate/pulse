import type { RingSpan, Scale } from './types';

export const MIN_STRETCH_SECS = 30;

/** The seconds of the sit the braid and the cloud look at. */
export interface Stretch {
  from: number;
  to: number;
}

export function ringStretch(ring: RingSpan, duration: number): Stretch {
  return { from: ring.from, to: Math.min(ring.to, duration) };
}

/**
 * The span dragged from `a` to `b`, inside the sit; a drag shorter than 30
 * seconds widens to 30 about its middle.
 */
export function dragStretch(a: number, b: number, duration: number): Stretch {
  if (duration <= MIN_STRETCH_SECS) return { from: 0, to: duration };
  let from = Math.max(0, Math.min(a, b));
  let to = Math.min(duration, Math.max(a, b));
  if (to - from < MIN_STRETCH_SECS) {
    const middle = (from + to) / 2;
    from = middle - MIN_STRETCH_SECS / 2;
    to = middle + MIN_STRETCH_SECS / 2;
    if (from < 0) {
      to -= from;
      from = 0;
    }
    if (to > duration) {
      from -= to - duration;
      to = duration;
    }
  }
  return { from, to };
}

/** "0–5", "5–10" … for each ring, the last ending where the sit does. */
export function stretchLabels(rings: RingSpan[], duration: number): string[] {
  return rings.map((ring) => `${Math.round(ring.from / 60)}–${Math.round(Math.min(ring.to, duration) / 60)}`);
}

/** The moment at `x` in a picture's viewBox, kept inside the picture's seconds. */
export function timeAt(scale: Scale, x: number): number {
  const t = scale.from + ((x - scale.left) / (scale.right - scale.left)) * (scale.to - scale.from);
  return Math.min(scale.to, Math.max(scale.from, t));
}

/** The ring that holds `at`, the last ring for moments past the end. */
export function ringOf(rings: RingSpan[], at: number): number {
  let ring = 0;
  for (let i = 0; i < rings.length; i++) if (rings[i]!.from <= at) ring = i;
  return ring;
}
