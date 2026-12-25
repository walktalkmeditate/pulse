import type { Beat, Breath, Opened, Reading, Seal, Span } from './types';

export interface Made {
  duration: number;
  /** Heart rate at each moment of the sit, in beats a minute; no heart without it. */
  bpm?: (t: number) => number;
  heartGaps?: Span[];
  /** Start, length and whether it was in step, for each in-breath. */
  breaths?: [number, number, boolean][];
  movements?: number[];
  settling?: number | null;
  practice?: string;
  startedAt?: string;
  note?: string | null;
}

/** An opened sit made to order, for tests: only what the pages read of it. */
export function madeSit(made: Made): Opened {
  const { duration, bpm, heartGaps = [], movements = [], settling = null, note = null } = made;
  const { practice = 'zazen', startedAt = '2026-12-16T06:35:00+09:00' } = made;
  const breaths: Breath[] = (made.breaths ?? []).map(([start, inhale, inStep]) => ({ start, inhale, exhale: null, inStep }));
  const beats = bpm ? beatsOf(bpm, duration, heartGaps) : [];
  const ringSecs = 300;
  const seal: Seal = {
    practice,
    caption: { minutes: Math.round(duration / 60), practice, startedAt, note },
    ringSecs,
    startAngle: 1,
    weights: Array.from({ length: Math.max(1, Math.ceil(duration / ringSecs)) }, () => 0.5),
    marks: breaths.map(({ start, inhale, inStep }) => ({
      ring: Math.floor(start / ringSecs),
      start,
      end: start + inhale,
      stroke: inStep ? 'inStep' : 'breath',
    })),
    settling,
    movements,
  };
  const reading: Reading = {
    duration,
    ringSecs,
    heart: beats.map(({ at, rrMs }): Span => [at, 60_000 / rrMs]),
    breath: breaths.map(({ start }): Span => [start, 0]),
    beats,
    breaths,
    movements: movements.map((at): Span => [at, at + 2]),
    lowSignal: [],
    heartGaps,
    motionGaps: [],
    inStep: [],
    settling,
    wobble: null,
  };
  return {
    summary: {
      analysisVersion: 3,
      startedAt,
      practice,
      durationSecs: duration,
      meanHeartRate: 'tooShort',
      settlingSecs: settling === null ? 'noSettlingPoint' : { measured: settling },
      breathRate: 'tooShort',
      rmssdMs: 'tooShort',
    },
    rows: [],
    seal,
    legend: { radius: 0.47, start: 0, sweep: 3 },
    rings: seal.weights.map((_, i) => ({ radius: 0.39 - i * 0.046, reach: 0.02, from: i * ringSecs, to: (i + 1) * ringSecs })),
    reading,
  };
}

function beatsOf(bpm: (t: number) => number, duration: number, gaps: Span[]): Beat[] {
  const beats: Beat[] = [];
  for (let at = 60 / bpm(0); at < duration; at += 60 / bpm(at)) {
    if (!gaps.some(([from, to]) => at > from && at < to)) beats.push({ at, rrMs: 60_000 / bpm(at), corrected: false });
  }
  return beats;
}
