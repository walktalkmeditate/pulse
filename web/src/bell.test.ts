import { describe, expect, it } from 'vitest';
import { type AudioLike, Bell } from './bell';

/** An audio context that writes down the oscillators and gains it is asked for. */
function audio(state: 'running' | 'suspended' = 'running') {
  const made: { frequency: number; started: number; stopped: number; gain: unknown[][] }[] = [];
  let resumed = 0;
  const context = {
    currentTime: 10,
    state,
    destination: { name: 'speakers' },
    resume: async () => {
      resumed += 1;
    },
    createOscillator() {
      const oscillator = {
        frequency: { value: 0 },
        connect: (gain: { record: unknown[][] }) => {
          made.push({ frequency: oscillator.frequency.value, started: 0, stopped: 0, gain: gain.record });
          return gain;
        },
        start: (at: number) => {
          const last = made.at(-1);
          if (last) last.started = at;
        },
        stop: (at: number) => {
          const last = made.at(-1);
          if (last) last.stopped = at;
        },
      };
      return oscillator;
    },
    createGain() {
      const record: unknown[][] = [];
      return {
        record,
        gain: {
          setValueAtTime: (value: number, at: number) => void record.push(['set', value, at]),
          linearRampToValueAtTime: (value: number, at: number) =>
            void record.push(['ramp', Number(value.toFixed(4)), Number(at.toFixed(3))]),
          setTargetAtTime: (value: number, at: number, constant: number) =>
            void record.push(['target', value, Number(at.toFixed(3)), Number(constant.toFixed(3))]),
        },
        connect: () => undefined,
      };
    },
  };
  return { made, context: context as unknown as AudioLike, resumed: () => resumed };
}

describe('the bell', () => {
  it('strikes the CLI’s bowl: five partials over 262 Hz, each fading at its own rate for six seconds', () => {
    // #given
    const { made, context } = audio();
    const bell = new Bell(() => context, 'bowl');
    bell.unlock();
    // #when
    bell.ring();
    // #then
    expect(made.map((partial) => Number(partial.frequency.toFixed(2)))).toEqual([262, 263.05, 723.12, 1414.8, 2339.66]);
    expect(made.map((partial) => [partial.started, partial.stopped])).toEqual(Array(5).fill([10, 16]));
    expect(made[0]?.gain).toEqual([
      ['set', 0, 10],
      ['ramp', 0.1012, 10.005],
      ['target', 0, 10.005, 1.667],
    ]);
    expect(made.map((partial) => partial.gain[2]?.[3])).toEqual([1.667, 1.667, 1.111, 0.714, 0.5]);
  });

  it('rings nothing when the sit has no bell', () => {
    // #given
    const { made, context } = audio();
    const bell = new Bell(() => context, 'none');
    bell.unlock();
    // #when
    bell.ring();
    // #then
    expect(made).toEqual([]);
  });

  it('wakes a suspended audio context on the click that unlocks it', () => {
    // #given
    const { context, resumed } = audio('suspended');
    const bell = new Bell(() => context, 'bowl');
    // #when
    bell.unlock();
    // #then
    expect(resumed()).toBe(1);
  });

  it('stays quiet when the browser gives it no audio', () => {
    // #given
    const bell = new Bell(() => null, 'bowl');
    // #when
    bell.unlock();
    // #then
    expect(() => bell.ring()).not.toThrow();
  });
});
