import type { Breath, RingSpan, Span } from './types';

const HEART_REACH_SECS = 2;

export interface Moment {
  ring: number;
  at: number;
}

/**
 * The ring under a point of the seal (in its unit square) and the moment
 * there: the nearest ring within its reach, the time clockwise from the start.
 */
export function locate(point: { x: number; y: number }, rings: RingSpan[], startAngle: number): Moment | null {
  const dx = point.x - 0.5;
  const dy = point.y - 0.5;
  const distance = Math.hypot(dx, dy);
  let ring = -1;
  for (let i = 0; i < rings.length; i++) {
    if (ring < 0 || Math.abs(distance - rings[i]!.radius) < Math.abs(distance - rings[ring]!.radius)) ring = i;
  }
  const span = rings[ring];
  if (!span || Math.abs(distance - span.radius) > span.reach) return null;
  const turned = (((Math.atan2(dy, dx) - startAngle) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return { ring, at: span.from + (turned / (2 * Math.PI)) * (span.to - span.from) };
}

/** Of the breaths drawn on `ring`, the one whose dash is nearest in time to `at`. */
export function breathNear(breaths: Breath[], ring: RingSpan, at: number): Breath | null {
  let best: Breath | null = null;
  let bestDistance = Infinity;
  for (const breath of breaths) {
    const end = breath.start + breath.inhale;
    if (breath.start >= ring.to || end <= ring.from) continue;
    const distance = at < breath.start ? breath.start - at : at > end ? at - end : 0;
    if (distance < bestDistance) {
      best = breath;
      bestDistance = distance;
    }
  }
  return best;
}

/** The heart rate recorded within two seconds of `at`, if any. */
export function heartAt(heart: Span[], at: number): number | null {
  let best: Span | null = null;
  for (const sample of heart) {
    if (!best || Math.abs(sample[0] - at) < Math.abs(best[0] - at)) best = sample;
  }
  return best && Math.abs(best[0] - at) <= HEART_REACH_SECS ? best[1] : null;
}

/** "6:41", or "1:06:41" past an hour, from the start of the sit. */
export function timeText(secs: number): string {
  const whole = Math.max(0, Math.floor(secs));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const seconds = String(whole % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

/** "6:41 · in 3.4 s · out 4.7 s · in step", leaving off what isn't known or so. */
export function breathLine(breath: Breath): string {
  const parts = [timeText(breath.start), `in ${breath.inhale.toFixed(1)} s`];
  if (breath.exhale !== null) parts.push(`out ${breath.exhale.toFixed(1)} s`);
  if (breath.inStep) parts.push('in step');
  return parts.join(' · ');
}

/** "6:41 · 62 bpm". */
export function heartLine(at: number, bpm: number): string {
  return `${timeText(at)} · ${Math.round(bpm)} bpm`;
}
