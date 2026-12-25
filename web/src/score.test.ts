import { beforeAll, describe, expect, it } from 'vitest';
import { madeSit } from './made-sit';
import { loadRealCore } from './real-core';
import { HUM_STEPS, scoreOf } from './score';
import { exampleSit } from './wasm';

const every = (secs: number, until: number, inhale = 3): [number, number, boolean][] =>
  Array.from({ length: Math.floor(until / secs) }, (_, i) => [i * secs, inhale, false]);

describe('a sit as a score', () => {
  beforeAll(loadRealCore);

  it('is thirty times faster than the sit, and never shorter than twenty seconds', () => {
    // #when
    const lengths = [1200, 300, 8].map((duration) => scoreOf(madeSit({ duration })).secs);
    // #then
    expect(lengths).toEqual([40, 20, 20]);
  });

  it('has a note for each in-breath, when it came', () => {
    // #given
    const sit = madeSit({ duration: 1200, breaths: [[30, 2, false], [600, 3, true], [1190, 4, false]] });
    // #when
    const { notes } = scoreOf(sit);
    // #then
    expect(notes.map(({ at }) => at)).toEqual([1, 20, expect.closeTo(39.67, 2)]);
    expect(notes.map(({ bright }) => bright)).toEqual([false, true, false]);
  });

  it('sinks as the in-breaths lengthen', () => {
    // #given
    const breaths = every(10, 200).map(([start], i): [number, number, boolean] => [start, 1.5 + i * 0.2, false]);
    // #when
    const pitches = scoreOf(madeSit({ duration: 200, breaths })).notes.map(({ hz }) => hz);
    // #then
    expect(pitches).toEqual([...pitches].sort((a, b) => b - a));
    expect(new Set(pitches).size).toBeGreaterThan(5);
  });

  it('keeps its range when one breath was far longer than the rest', () => {
    // #given
    const breaths = every(6, 240).map(([start], i): [number, number, boolean] => [start, 2 + (i % 5) * 0.4, false]);
    breaths[7]![1] = 19;
    // #when
    const pitches = scoreOf(madeSit({ duration: 240, breaths })).notes.map(({ hz }) => hz);
    // #then
    expect(new Set(pitches).size).toBeGreaterThan(4);
  });

  it('stays in the middle of its range when every breath was alike', () => {
    // #given
    const breaths = every(10, 100);
    // #when
    const pitches = new Set(scoreOf(madeSit({ duration: 100, breaths })).notes.map(({ hz }) => hz));
    // #then
    expect(pitches.size).toBe(1);
    expect([...pitches][0]).toBeGreaterThan(200);
    expect([...pitches][0]).toBeLessThan(400);
  });

  it('hums the heart two octaves up', () => {
    // #given
    const sit = madeSit({ duration: 1200, bpm: (t) => (t < 600 ? 60 : 50) });
    // #when
    const hum = scoreOf(sit).hum!;
    // #then
    expect(hum.hz[10 * HUM_STEPS]).toBeCloseTo(120, 0);
    expect(hum.hz[30 * HUM_STEPS]).toBeCloseTo(100, 0);
  });

  it('falls silent where no heart was heard, without a click', () => {
    // #given
    const sit = madeSit({ duration: 1200, bpm: () => 60, heartGaps: [[500, 800]] });
    // #when
    const { level } = scoreOf(sit).hum!;
    const jumps = [...level].slice(1).map((value, i) => Math.abs(value - level[i]!));
    // #then
    expect([level[10 * HUM_STEPS], level[22 * HUM_STEPS], level[35 * HUM_STEPS]]).toEqual([1, 0, 1]);
    expect(Math.max(...jumps)).toBeLessThan(0.1);
  });

  it('is only what there was: no heart, no hum; no breath, no notes', () => {
    // #when
    const breathOnly = scoreOf(madeSit({ duration: 300, breaths: every(10, 300) }));
    const heartOnly = scoreOf(madeSit({ duration: 300, bpm: () => 60, movements: [150] }));
    // #then
    expect([breathOnly.hum, breathOnly.notes.length]).toEqual([null, 30]);
    expect([heartOnly.notes, heartOnly.knocks]).toEqual([[], [10]]);
  });

  it('plays the story’s sit in forty seconds, with one knock for the knee', () => {
    // #when
    const sit = exampleSit();
    const { secs, notes, knocks, hum } = scoreOf(sit);
    // #then
    expect([Math.round(secs), knocks.length]).toEqual([40, 1]);
    expect(notes).toHaveLength(sit.reading.breaths.length);
    expect(Math.min(...hum!.hz)).toBeGreaterThan(60);
    expect(Math.max(...hum!.hz)).toBeLessThan(240);
  });
});
