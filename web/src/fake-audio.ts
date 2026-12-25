import type { AudioLike } from './bell';

/** A sound that was asked for: when it plays, and how high. */
export interface Sounded {
  hz: number;
  from: number;
  to: number;
}

/** An audio context whose clock moves only when told to, and which writes down what it is asked to play. */
export class FakeAudio {
  currentTime = 10;
  state = 'running';
  readonly destination = {};
  readonly sounded: Sounded[] = [];
  /** Gains fading to nothing by themselves or because someone stopped them, by when. */
  readonly faded: number[] = [];
  disconnected = 0;

  get like(): AudioLike {
    return this as unknown as AudioLike;
  }

  async resume(): Promise<void> {
    this.state = 'running';
  }

  createOscillator(): object {
    const sound: Sounded = { hz: 0, from: 0, to: Number.POSITIVE_INFINITY };
    const pitch = (value: number) => {
      sound.hz = value;
    };
    return {
      type: 'sine',
      frequency: {
        set value(hz: number) {
          pitch(hz);
        },
        setValueAtTime: pitch,
        exponentialRampToValueAtTime: pitch,
        setValueCurveAtTime: (curve: Float32Array) => pitch(curve[0]!),
      },
      connect: (to: object) => to,
      start: (at: number) => {
        sound.from = at;
        this.sounded.push(sound);
      },
      stop: (at = this.currentTime) => {
        sound.to = at;
      },
    };
  }

  createGain(): object {
    return {
      gain: {
        value: 1,
        setValueAtTime: () => {},
        linearRampToValueAtTime: () => {},
        setValueCurveAtTime: () => {},
        cancelScheduledValues: () => {},
        setTargetAtTime: (value: number, at: number) => {
          if (value === 0) this.faded.push(at);
        },
      },
      connect: (to: object) => to,
      disconnect: () => {
        this.disconnected += 1;
      },
    };
  }
}
