import type { Beat, Reading } from './types';

export const CURVE_STEPS = 240;
/** The average reaches over several breaths, so that their own rhythm leaves no false wave in it. */
const AVERAGE_SECS = { most: 45, least: 30 };
/** The lowest and highest are looked for within about a breath. */
const BREATH_SECS = 7;
const MISSED_SECS = 5;

/** The heart around one moment, in beats a minute. */
export interface HeartPoint {
  mean: number;
  low: number;
  high: number;
}

/** The heart at `CURVE_STEPS` + 1 moments from a sit's start to its end; null where none was heard. */
export function heartCurve({ beats, duration, heartGaps }: Reading): (HeartPoint | null)[] {
  const rates = ratesOf(beats);
  const reach = Math.max(BREATH_SECS, duration / CURVE_STEPS / 2);
  let first = 0;
  return Array.from({ length: CURVE_STEPS + 1 }, (_, step) => {
    const at = (step / CURVE_STEPS) * duration;
    if (heartGaps.some(([from, to]) => at > from && at < to)) return null;
    const edge = Math.max(AVERAGE_SECS.least, Math.min(at, duration - at));
    const wide = Math.max(reach, Math.min(AVERAGE_SECS.most, edge));
    while (first < rates.length && rates[first]!.at < at - AVERAGE_SECS.most - reach) first += 1;
    let [sum, weight, low, high] = [0, 0, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (let i = first; i < rates.length && rates[i]!.at < at + wide; i += 1) {
      const { bpm, at: beat } = rates[i]!;
      const off = Math.abs(beat - at);
      if (off >= wide) continue;
      const share = 0.5 + 0.5 * Math.cos((Math.PI * off) / wide);
      sum += bpm * share;
      weight += share;
      if (off <= reach) [low, high] = [Math.min(low, bpm), Math.max(high, bpm)];
    }
    return weight > 0 && high > 0 ? { mean: sum / weight, low, high } : null;
  });
}

/** The heart rate at each beat, over it and the next, so that one odd interval doesn't stand out. */
function ratesOf(beats: Beat[]): { at: number; bpm: number }[] {
  return beats.flatMap(({ at, rrMs }, i) => {
    const next = beats[i + 1];
    if (!next || next.at - at > MISSED_SECS) return [];
    return [{ at, bpm: 120_000 / (rrMs + next.rrMs) }];
  });
}
