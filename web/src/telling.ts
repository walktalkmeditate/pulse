import { type ScrollMix, smooth } from './lake/camera';
import type { Lake, Layer, Scene } from './lake/lake';
import { breathAt, type SealOnWater } from './lake/seal-on-water';
import { minutesIn, STORY, storyMoment } from './story';
import type { Opened } from './types';

const ARRIVING_SECS = 4.2;
const OPENING_BELL_BY = 8;
const LOST_BEATS_SECS = 12;
const LOST_BREATH_SECS = 20;
const FIDGET_STIR = 0.35;
const REST: ScrollMix = { from: 'arrival', to: 'bell', at: 0 };

export interface TellingDeps {
  lake: Pick<Lake, 'beat' | 'ring' | 'stir' | 'breathe'>;
  water: Pick<SealOnWater, 'set' | 'beat' | 'under'>;
  bell(): void;
  /** Seconds into the sit its song is, while it plays. */
  sung(): number | null;
  reduced: boolean;
}

/**
 * The example sit, told on the water. The scroll says how much of its seal is
 * written, while its heart beats and its breath moves in real time.
 */
export class Telling implements Layer {
  /** How far into the sit the seal is, in words. */
  minutes = '';
  /** Nothing is told while someone is still on the way to the stone. */
  waiting = false;
  private mix = REST;
  private arrived = 0;
  private living = 0;
  private told: number | null = null;
  private beat = 0;
  private nextBeatAt = 0;
  private breathing = 0;

  constructor(
    private readonly sit: Opened,
    private readonly deps: TellingDeps,
  ) {}

  scrolled(mix: ScrollMix): void {
    this.mix = mix;
  }

  /** The part the scroll is nearest to. */
  get near(): ScrollMix['from'] {
    return this.mix.at < 0.5 ? this.mix.from : this.mix.to;
  }

  /** Takes the story up again without ringing for what it passed while away. */
  resume(): void {
    this.told = null;
  }

  under(scene: Scene): void {
    if (this.waiting) return;
    const { reduced, water } = this.deps;
    this.arrived = reduced ? 1 : Math.min(1, this.arrived + scene.dt / ARRIVING_SECS);
    this.living += scene.dt;
    const sung = this.deps.sung();
    const at = sung ?? this.moment();
    if (!reduced) {
      this.live(at, scene);
      if (sung === null) this.pass(at);
    }
    this.told = sung === null ? at : null;
    this.minutes = minutesIn(at);
    water.set({ seal: this.sit.seal, beats: this.sit.reading.beats, until: at });
    water.under(scene);
  }

  private moment(): number {
    const { duration } = this.sit.reading;
    const living = Math.min(duration, STORY[0]!.until * smooth(this.arrived) + this.living);
    const at = this.deps.reduced ? Math.round(this.mix.at) : this.mix.at;
    return storyMoment({ ...this.mix, at }, this.deps.reduced ? STORY[0]!.until : living);
  }

  private live(at: number, { now, dt }: Scene): void {
    const { beats, breaths } = this.sit.reading;
    if (Math.abs(beats[this.beat]!.at - at) > LOST_BEATS_SECS) {
      this.beat = Math.max(0, beats.findLastIndex((beat) => beat.at <= at));
    }
    if (now >= this.nextBeatAt) {
      this.deps.lake.beat();
      this.deps.water.beat(now);
      this.beat = (this.beat + 1) % beats.length;
      this.nextBeatAt = now + beats[this.beat]!.rrMs / 1000;
    }
    this.breathing += dt;
    if (Math.abs(this.breathing - at) > LOST_BREATH_SECS) this.breathing = at;
    this.deps.lake.breathe(breathAt(breaths, this.breathing));
  }

  /** The bells at either end and the knee's movement, as the scroll passes them. */
  private pass(at: number): void {
    const was = this.told;
    if (was === null || this.arrived < 1) return;
    const { lake, bell } = this.deps;
    const closing = this.sit.reading.duration - OPENING_BELL_BY;
    if ((was > OPENING_BELL_BY && at <= OPENING_BELL_BY) || (was < closing && at >= closing)) {
      lake.ring(0, 0, 'bell');
      bell();
    }
    if (this.sit.seal.movements.some((moved) => was < moved && at >= moved)) {
      lake.stir(FIDGET_STIR);
      lake.ring(0.2, 0.2, 'landing');
      lake.ring(-0.15, 0.1, 'touch');
    }
  }
}
