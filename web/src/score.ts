import type { Beat, Breath, Opened, Reading } from './types';

const SPEED = 30;
const SHORTEST_SECS = 20;
/** A yo scale, D E G A B, lowest first. */
const SCALE_HZ = [146.83, 164.81, 196, 220, 246.94, 293.66, 329.63, 392, 440, 493.88];
/** In-breaths that differ by less than this are told apart by less of the scale. */
const LEAST_SPREAD_SECS = 1;
const OUTLYING_SHARE = 0.05;
/** One beat a second, thirty times faster and two octaves up, is 120 Hz. */
const HUM_HZ_PER_BPM = 2;
const HUM_FADE_SECS = 0.35;
const UNHEARD_SECS = 5;
/** How many times a second of the song the hum is given: enough to carry the breath's pull on the heart. */
export const HUM_STEPS = 60;

export interface Note {
  at: number;
  hz: number;
  /** Heart and breath were in step. */
  bright: boolean;
}

/** The heart as a tone: its pitch, and whether it was heard, `HUM_STEPS` times a second. */
export interface Hum {
  hz: Float32Array<ArrayBuffer>;
  level: Float32Array<ArrayBuffer>;
}

/** A sit as sound, in seconds of the song. */
export interface Score {
  secs: number;
  /** Seconds of the sit in a second of the song. */
  rate: number;
  notes: Note[];
  knocks: number[];
  hum: Hum | null;
}

export function scoreOf({ reading, seal }: Opened): Score {
  const secs = Math.max(SHORTEST_SECS, reading.duration / SPEED);
  const rate = reading.duration / secs;
  const pitch = pitchOf(reading.breaths);
  return {
    secs,
    rate,
    notes: reading.breaths.map((breath) => ({ at: breath.start / rate, hz: pitch(breath.inhale), bright: breath.inStep })),
    knocks: seal.movements.map((at) => at / rate),
    hum: humOf(reading, secs, rate),
  };
}

/** Lower the longer an in-breath lasted, among this sit's own; one far from the rest doesn't stretch the scale. */
function pitchOf(breaths: Breath[]): (inhale: number) => number {
  const lengths = breaths.map((breath) => breath.inhale).sort((a, b) => a - b);
  const share = (of: number) => lengths[Math.round(of * (lengths.length - 1))] ?? 0;
  const [short, long] = [share(OUTLYING_SHARE), share(1 - OUTLYING_SHARE)];
  const spread = Math.max(LEAST_SPREAD_SECS, long - short);
  const longest = (short + long + spread) / 2;
  return (inhale) => {
    const height = Math.min(Math.max((longest - inhale) / spread, 0), 1);
    return SCALE_HZ[Math.round(height * (SCALE_HZ.length - 1))]!;
  };
}

function humOf({ beats, heartGaps }: Reading, secs: number, rate: number): Hum | null {
  if (beats.length < 2) return null;
  const steps = Math.ceil(secs * HUM_STEPS);
  const [hz, level] = [new Float32Array(steps), new Float32Array(steps)];
  let near = 0;
  let loud = 0;
  for (let step = 0; step < steps; step += 1) {
    const moment = (step / HUM_STEPS) * rate;
    while (near < beats.length - 1 && beats[near]!.at < moment) near += 1;
    const heard = isHeard(beats, near, moment) && !heartGaps.some(([from, to]) => moment > from && moment < to);
    const change = 1 / (HUM_FADE_SECS * HUM_STEPS);
    loud = Math.min(Math.max(loud + (heard ? change : -change), 0), 1);
    hz[step] = (60_000 / beats[near]!.rrMs) * HUM_HZ_PER_BPM;
    level[step] = loud;
  }
  return { hz, level };
}

function isHeard(beats: Beat[], next: number, moment: number): boolean {
  const reach = Math.min(Math.abs(beats[next]!.at - moment), Math.abs((beats[next - 1]?.at ?? Number.NEGATIVE_INFINITY) - moment));
  return reach <= UNHEARD_SECS;
}
