import { type AudioLike, strike } from './bell';
import { type Hum, type Note, type Score, scoreOf } from './score';
import type { Opened } from './types';

const LEAD_SECS = 0.12;
/** Sounds are made this far ahead, so an hour's sit is never thousands of them at once. */
const AHEAD_SECS = 4;
const EVERY_MS = 1000;
const TAIL_SECS = 4.5;
const STOPPING = { lifetime: 0.06, letGoMs: 500 };
const BOWL_LEVEL = 0.2;
const HUM_LEVEL = 0.055;
const HUM_SWELL_SECS = { in: 2.5, out: 1.5 };
/** Each partial of a note: its ratio, its strength, its strength where heart and breath were in step, and its lifetime. */
const NOTE_PARTIALS: [number, number, number, number][] = [
  [1, 0.05, 0.05, 0.55],
  [2, 0.005, 0.017, 0.3],
  [3.01, 0, 0.007, 0.18],
];
const NOTE_SECS = 2.6;
/** A wooden knock: pitch, strength and lifetime. */
const KNOCK_PARTIALS: [number, number, number][] = [
  [410, 0.2, 0.035],
  [1130, 0.09, 0.014],
];
const KNOCK_SECS = 0.5;

interface Playing {
  sit: Opened;
  score: Score;
  audio: AudioLike;
  out: GainNode;
  hum: OscillatorNode | null;
  start: number;
  /** How much of the song has been made, in its own seconds. */
  made: number;
  rest: () => void;
}

/** Plays one sit at a time as sound: a note for each in-breath over the hum of the heart. */
export class Song {
  private playing: Playing | null = null;

  constructor(
    private readonly makeAudio: () => AudioLike | null,
    private readonly every = (run: () => void, ms: number): (() => void) => {
      const id = setInterval(run, ms);
      return () => clearInterval(id);
    },
  ) {}

  play(sit: Opened): void {
    this.stop();
    const audio = this.makeAudio();
    if (!audio) return;
    if (audio.state !== 'running') void audio.resume().catch(() => undefined);
    const out = audio.createGain();
    out.connect(audio.destination);
    const score = scoreOf(sit);
    const start = audio.currentTime + LEAD_SECS;
    const hum = score.hum && playHum(audio, out, score.hum, score.secs, start);
    const rest = this.every(() => this.goOn(), EVERY_MS);
    this.playing = { sit, score, audio, out, hum, start, made: 0, rest };
    this.goOn();
  }

  stop(): void {
    const playing = this.playing;
    if (!playing) return;
    this.playing = null;
    playing.rest();
    const { audio, out, hum } = playing;
    const now = audio.currentTime;
    out.gain.cancelScheduledValues(0);
    out.gain.setTargetAtTime(0, now, STOPPING.lifetime);
    hum?.stop(now + STOPPING.letGoMs / 1000);
    setTimeout(() => out.disconnect(), STOPPING.letGoMs);
  }

  /** How far into `sit` its song is, in seconds of the sit; null while it isn't playing. */
  moment(sit: Opened): number | null {
    if (this.playing?.sit !== sit) return null;
    const { score } = this.playing;
    return Math.min(Math.max(this.gone(this.playing), 0), score.secs) * score.rate;
  }

  private gone({ audio, start }: Playing): number {
    return audio.currentTime - start;
  }

  private goOn(): void {
    const playing = this.playing;
    if (!playing) return;
    const { score, audio, out, start, made } = playing;
    const gone = this.gone(playing);
    if (gone > score.secs + TAIL_SECS) {
      this.stop();
      return;
    }
    const until = gone + AHEAD_SECS;
    const due = (at: number) => at >= made && at < until;
    for (const note of score.notes) if (due(note.at)) playNote(audio, out, note, start + note.at);
    for (const at of score.knocks) if (due(at)) knock(audio, out, start + at);
    for (const at of [0, score.secs]) if (due(at)) strike(audio, out, start + at, BOWL_LEVEL);
    playing.made = until;
  }
}

function playNote(audio: AudioLike, out: AudioNode, { hz, bright }: Note, at: number): void {
  for (const [ratio, plain, inStep, lifetime] of NOTE_PARTIALS) {
    const strength = bright ? inStep : plain;
    if (strength === 0) continue;
    const [voice, gain] = [audio.createOscillator(), audio.createGain()];
    voice.frequency.value = hz * ratio;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(strength, at + 0.022);
    gain.gain.setTargetAtTime(0, at + 0.03, lifetime);
    voice.connect(gain).connect(out);
    voice.start(at);
    voice.stop(at + NOTE_SECS);
  }
}

function knock(audio: AudioLike, out: AudioNode, at: number): void {
  for (const [hz, strength, lifetime] of KNOCK_PARTIALS) {
    const [voice, gain] = [audio.createOscillator(), audio.createGain()];
    voice.frequency.setValueAtTime(hz * 1.25, at);
    voice.frequency.exponentialRampToValueAtTime(hz, at + 0.03);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(strength, at + 0.002);
    gain.gain.setTargetAtTime(0, at + 0.004, lifetime);
    voice.connect(gain).connect(out);
    voice.start(at);
    voice.stop(at + KNOCK_SECS);
  }
}

function playHum(audio: AudioLike, out: AudioNode, { hz, level }: Hum, secs: number, start: number): OscillatorNode {
  const [voice, gain] = [audio.createOscillator(), audio.createGain()];
  voice.type = 'triangle';
  voice.frequency.setValueCurveAtTime(hz, start, secs);
  const swells = level.map((heard, i) => {
    const at = (i / (level.length - 1)) * secs;
    return heard * HUM_LEVEL * Math.min(1, at / HUM_SWELL_SECS.in, (secs - at) / HUM_SWELL_SECS.out);
  });
  gain.gain.setValueAtTime(0, 0);
  gain.gain.setValueCurveAtTime(swells, start, secs);
  voice.connect(gain).connect(out);
  voice.start(start);
  voice.stop(start + secs);
  return voice;
}
