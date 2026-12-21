import { beforeAll, describe, expect, it } from 'vitest';
import { loadRealCore } from './real-core';
import { SteppedClock } from './stepped-clock';
import { type PacketKind, simulatedStrap, type StrapEvents } from './strap';
import { simulator } from './wasm';

const START_ECG = new Uint8Array([2, 0, 0, 1, 130, 0, 1, 1, 14, 0]);
const START_ACC = new Uint8Array([2, 2, 0, 1, 50, 0, 1, 1, 16, 0, 2, 1, 2, 0]);

function listener(): { heard: [PacketKind, number[]][]; events: StrapEvents } {
  const heard: [PacketKind, number[]][] = [];
  return {
    heard,
    events: {
      packet: (kind, bytes) => void heard.push([kind, [...bytes]]),
      disconnected: () => {},
      reconnected: () => {},
    },
  };
}

beforeAll(loadRealCore);

describe('the simulated strap', () => {
  it('is named as the CLI names it, with PMD, and says it is simulated', () => {
    // #given
    const strap = simulatedStrap(simulator(7), new SteppedClock());
    // #when
    const about = [strap.name, strap.firmware, strap.hasPmd, strap.simulated];
    // #then
    expect(about).toEqual(['Simulated H10', 'simulated', true, true]);
  });

  it('sends a heartbeat packet about every second as its clock moves', async () => {
    // #given
    const clock = new SteppedClock();
    const strap = simulatedStrap(simulator(7), clock);
    const { heard, events } = listener();
    await strap.start(events);
    // #when
    clock.advance(5);
    // #then
    const beats = heard.filter(([kind]) => kind === 'heartRate').length;
    expect(beats >= 4 && beats <= 6).toBe(true);
  });

  it('answers commands, and streams what they started', async () => {
    // #given
    const clock = new SteppedClock();
    const strap = simulatedStrap(simulator(7), clock);
    const { heard, events } = listener();
    await strap.start(events);
    // #when
    await strap.send(START_ECG);
    await strap.send(START_ACC);
    clock.advance(2);
    // #then
    expect(heard.filter(([kind]) => kind === 'pmdControl').map(([, bytes]) => bytes)).toEqual([
      [240, 2, 0, 0, 0],
      [240, 2, 2, 0, 0],
    ]);
    expect(heard.some(([kind]) => kind === 'pmdData')).toBe(true);
  });

  it('falls silent once closed', async () => {
    // #given
    const clock = new SteppedClock();
    const strap = simulatedStrap(simulator(7), clock);
    const { heard, events } = listener();
    await strap.start(events);
    clock.advance(2);
    const before = heard.length;
    // #when
    strap.close();
    clock.advance(5);
    // #then
    expect(heard.length).toBe(before);
  });
});
