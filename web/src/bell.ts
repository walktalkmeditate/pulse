/** The CLI's bowl, partial by partial: frequency ratio, amplitude, decay per second. */
const PARTIALS: [number, number, number][] = [
  [1, 1, 0.6],
  [1.004, 0.6, 0.6],
  [2.76, 0.5, 0.9],
  [5.4, 0.25, 1.4],
  [8.93, 0.12, 2.0],
];
const FUNDAMENTAL_HZ = 262;
const PEAK = 0.25;
const ATTACK_SECS = 0.005;
const BELL_SECONDS = 6;

export type BellMode = 'bowl' | 'none';

/** The few parts of Web Audio pulse uses. */
export interface AudioLike {
  readonly currentTime: number;
  readonly state: string;
  readonly destination: AudioNode;
  resume(): Promise<void>;
  createOscillator(): OscillatorNode;
  createGain(): GainNode;
}

/**
 * The sit's bell: the CLI's bowl, made with oscillators. Browsers start audio
 * only after a click, so `unlock` is called on the click that begins the sit.
 */
export class Bell {
  private audio: AudioLike | null = null;

  constructor(
    private readonly makeAudio: () => AudioLike | null,
    private readonly mode: BellMode,
  ) {}

  unlock(): void {
    if (this.mode === 'none') return;
    this.audio ??= this.makeAudio();
    if (this.audio?.state === 'suspended') void this.audio.resume().catch(() => undefined);
  }

  ring(): void {
    const audio = this.audio;
    if (this.mode === 'none' || !audio) return;
    strike(audio, audio.destination, audio.currentTime, PEAK);
  }
}

/** Strikes the bowl once, `at` the audio's own time; `level` is as loud as it gets. */
export function strike(audio: AudioLike, out: AudioNode, at: number, level: number): void {
  const norm = PARTIALS.reduce((sum, [, amplitude]) => sum + amplitude, 0);
  for (const [ratio, amplitude, decay] of PARTIALS) {
    const oscillator = audio.createOscillator();
    oscillator.frequency.value = FUNDAMENTAL_HZ * ratio;
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime((level * amplitude) / norm, at + ATTACK_SECS);
    gain.gain.setTargetAtTime(0, at + ATTACK_SECS, 1 / decay);
    oscillator.connect(gain).connect(out);
    oscillator.start(at);
    oscillator.stop(at + BELL_SECONDS);
  }
}
