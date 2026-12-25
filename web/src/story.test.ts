import { beforeAll, describe, expect, it } from 'vitest';
import type { Place } from './lake/camera';
import { loadRealCore } from './real-core';
import { minutesIn, STORY, scrollMix, storyMoment } from './story';
import type { Opened } from './types';
import { exampleSit } from './wasm';

let sit: Opened;

beforeAll(() => {
  loadRealCore();
  sit = exampleSit();
});

const until = (place: Place) => STORY.find((part) => part.place === place)!.until;

describe('the story', () => {
  it('says only what the example sit did', () => {
    // #given
    const { summary, reading, seal } = sit;
    // #when
    const inStep = reading.breaths.filter((breath) => breath.inStep).length / reading.breaths.length;
    // #then
    expect(summary.startedAt.slice(11, 16)).toBe('06:40');
    expect([Math.round(reading.duration / 60), seal.ringSecs / 60]).toEqual([20, 5]);
    expect(seal.settling).toBeGreaterThan(until('breath'));
    expect(seal.settling).toBeLessThan(until('settling'));
    expect(seal.movements).toHaveLength(1);
    expect(seal.movements[0]).toBeGreaterThan(until('settling'));
    expect(seal.movements[0]).toBeLessThan(until('moving'));
    expect(inStep).toBeGreaterThan(0.95);
    expect(seal.weights[0]).toBeGreaterThan(seal.weights[3]!);
  });

  it('goes from the arrival to coming to sit, and the seal only grows once it is rewound', () => {
    // #when
    const untils = STORY.slice(1).map((part) => part.until);
    // #then
    expect(STORY.map((part) => part.place)).toEqual(['arrival', 'bell', 'breath', 'settling', 'moving', 'inStep', 'close', 'gather', 'end']);
    expect(untils).toEqual([...untils].sort((a, b) => a - b));
    expect(untils[0]).toBe(0);
  });
});

describe('the scroll', () => {
  const stops: { place: Place; at: number }[] = [
    { place: 'arrival', at: 0 },
    { place: 'bell', at: 1000 },
    { place: 'breath', at: 2000 },
  ];

  it('is a mix of the parts on either side of it', () => {
    // #then
    expect(scrollMix(stops, 250)).toEqual({ from: 'arrival', to: 'bell', at: 0.25 });
    expect(scrollMix(stops, 1500)).toEqual({ from: 'bell', to: 'breath', at: 0.5 });
  });

  it('holds the first part above it and the last below', () => {
    // #then
    expect(scrollMix(stops, -80)).toEqual({ from: 'arrival', to: 'bell', at: 0 });
    expect(scrollMix(stops, 9000)).toEqual({ from: 'bell', to: 'breath', at: 1 });
  });

  it('holds still when the page is too short to scroll', () => {
    // #given
    const flat = stops.map(({ place }) => ({ place, at: 0 }));
    // #then
    expect(scrollMix(flat, 0)).toEqual({ from: 'bell', to: 'breath', at: 0 });
  });
});

describe('how far into the sit the seal is', () => {
  it('is what the part says once the scroll is there', () => {
    // #then
    expect(storyMoment({ from: 'settling', to: 'moving', at: 0 }, 900)).toBe(until('settling'));
    expect(storyMoment({ from: 'settling', to: 'moving', at: 1 }, 900)).toBe(until('moving'));
  });

  it('is the living sit’s own moment on arrival, rewound to the first bell by scrolling', () => {
    // #given
    const at = (share: number) => storyMoment({ from: 'arrival', to: 'bell', at: share }, 800);
    // #then
    expect([at(0), at(1)]).toEqual([800, 0]);
    expect(at(0.3)).toBeGreaterThan(at(0.6));
  });

  it('is told in words', () => {
    // #then
    expect([4, 70, 840, 1200].map(minutesIn)).toEqual(['the first breath', 'one minute in', 'fourteen minutes in', 'twenty minutes']);
  });
});
