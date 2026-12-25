import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Scene } from './lake/lake';
import { loadRealCore } from './real-core';
import { STORY } from './story';
import { Telling } from './telling';
import type { Opened } from './types';
import { exampleSit } from './wasm';

let sit: Opened;
let did: string[];
let shown: number[];
let sung: number | null;

beforeAll(() => {
  loadRealCore();
  sit = exampleSit();
});

beforeEach(() => {
  did = [];
  shown = [];
  sung = null;
});

function telling(reduced = false): { told: Telling; pass: (secs: number) => void } {
  const told = new Telling(sit, {
    lake: {
      beat: () => void did.push('beat'),
      ring: (_x, _z, kind) => void did.push(kind),
      stir: () => void did.push('stir'),
      breathe: () => {},
    },
    water: { set: (what) => void shown.push(what!.until), beat: () => {}, under: () => {} },
    bell: () => void did.push('bowl'),
    sung: () => sung,
    reduced,
  });
  let now = 0;
  const pass = (secs: number) => {
    for (let gone = 0; gone < secs - 1e-9; gone += 0.05) {
      now += 0.05;
      told.under({ now, dt: reduced ? 0 : 0.05 } as Scene);
    }
  };
  return { told, pass };
}

const until = (place: string) => STORY.find((part) => part.place === place)!.until;

describe('telling the example sit', () => {
  it('writes the seal on arrival, up to a sit under way', () => {
    // #given
    const { pass } = telling();
    // #when
    pass(6);
    // #then
    expect(shown[0]).toBeLessThan(20);
    expect(shown.at(-1)).toBeGreaterThanOrEqual(until('arrival'));
    expect(shown).toEqual([...shown].sort((a, b) => a - b));
  });

  it('beats as fast as the sit’s own heart', () => {
    // #given
    const { pass } = telling();
    // #when
    pass(20);
    const beats = did.filter((what) => what === 'beat').length;
    // #then
    expect(beats).toBeGreaterThan(17);
    expect(beats).toBeLessThan(28);
  });

  it('rings the bell when the scroll reaches either end of the sit, once each', () => {
    // #given
    const { told, pass } = telling();
    pass(6);
    // #when
    told.scrolled({ from: 'bell', to: 'breath', at: 0 });
    pass(1);
    told.scrolled({ from: 'close', to: 'gather', at: 0 });
    pass(1);
    // #then
    expect(did.filter((what) => what === 'bowl')).toHaveLength(2);
    expect(did.filter((what) => what === 'bell')).toHaveLength(2);
  });

  it('stirs the water where the knee moved', () => {
    // #given
    const { told, pass } = telling();
    pass(6);
    told.scrolled({ from: 'settling', to: 'moving', at: 0 });
    pass(1);
    did = [];
    // #when
    told.scrolled({ from: 'settling', to: 'moving', at: 1 });
    pass(1);
    // #then
    expect(did.filter((what) => what === 'stir')).toHaveLength(1);
  });

  it('holds still with reduced motion, and neither beats nor rings', () => {
    // #given
    const { told, pass } = telling(true);
    pass(1);
    // #when
    told.scrolled({ from: 'bell', to: 'breath', at: 0.4 });
    pass(1);
    // #then
    expect([shown[0], shown.at(-1)]).toEqual([until('arrival'), until('bell')]);
    expect(did).toEqual([]);
  });

  it('writes the seal as its song plays, without ringing over it', () => {
    // #given
    const { told, pass } = telling();
    pass(6);
    told.scrolled({ from: 'close', to: 'gather', at: 0 });
    pass(1);
    did = [];
    // #when
    sung = 0;
    pass(0.1);
    const atFirst = [shown.at(-1), told.minutes];
    sung = 480;
    pass(0.1);
    const later = [shown.at(-1), told.minutes];
    sung = null;
    pass(0.1);
    // #then
    expect([atFirst, later]).toEqual([
      [0, 'the first breath'],
      [480, 'eight minutes in'],
    ]);
    expect(shown.at(-1)).toBe(until('close'));
    expect(did.filter((what) => what !== 'beat')).toEqual([]);
  });

  it('waits for whoever is still on the way, then begins from the start', () => {
    // #given
    const { told, pass } = telling();
    told.waiting = true;
    // #when
    pass(5);
    const waited = [shown.length, did.length, told.minutes];
    told.waiting = false;
    pass(0.1);
    // #then
    expect(waited).toEqual([0, 0, '']);
    expect(shown[0]).toBeLessThan(20);
  });
});
