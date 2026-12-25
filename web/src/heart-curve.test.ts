import { beforeAll, describe, expect, it } from 'vitest';
import { CURVE_STEPS, heartCurve } from './heart-curve';
import { madeSit } from './made-sit';
import { loadRealCore } from './real-core';
import { exampleSit } from './wasm';

describe('the heart across a sit', () => {
  beforeAll(loadRealCore);

  it('is as wide as each breath swayed it, around an average the breath leaves flat', () => {
    // #given
    const swaying = madeSit({ duration: 1200, bpm: (t) => 60 + 5 * Math.sin((2 * Math.PI * t) / 10) });
    // #when
    const curve = heartCurve(swaying.reading).slice(10, -10);
    // #then
    for (const point of curve) {
      expect(point!.mean).toBeCloseTo(60, 0);
      expect(point!.high - point!.low).toBeGreaterThan(5);
      expect(point!.high - point!.low).toBeLessThan(11);
    }
  });

  it('follows a heart that slows', () => {
    // #given
    const slowing = madeSit({ duration: 1200, bpm: (t) => 72 - t / 120 });
    // #when
    const curve = heartCurve(slowing.reading);
    // #then
    expect(curve[30]!.mean).toBeCloseTo(72 - 150 / 120, 0);
    expect(curve[210]!.mean).toBeCloseTo(72 - 1050 / 120, 0);
  });

  it('is broken where no heart was heard', () => {
    // #given
    const { reading } = madeSit({ duration: 1200, bpm: () => 60, heartGaps: [[400, 600]] });
    // #when
    const curve = heartCurve(reading);
    const at = (t: number) => curve[(t / 1200) * CURVE_STEPS];
    // #then
    expect([at(410), at(500), at(590)]).toEqual([null, null, null]);
    expect([at(390), at(610)].map((point) => Math.round(point!.mean))).toEqual([60, 60]);
  });

  it('is nothing without a heart', () => {
    // #then
    expect(heartCurve(madeSit({ duration: 300 }).reading).every((point) => point === null)).toBe(true);
  });

  it('holds for a sit of a few seconds, and one of three hours', () => {
    // #when
    const short = heartCurve(madeSit({ duration: 8, bpm: () => 60 }).reading);
    const long = heartCurve(madeSit({ duration: 10_800, bpm: () => 60 }).reading);
    // #then
    for (const curve of [short, long]) {
      expect(curve).toHaveLength(CURVE_STEPS + 1);
      for (const point of curve) expect(point!.mean).toBeCloseTo(60, 5);
    }
  });

  it('says of the story’s sit what its core says', () => {
    // #given
    const { reading, summary } = exampleSit();
    const { measured } = summary.meanHeartRate as { measured: number };
    // #when
    const means = heartCurve(reading).map((point) => point!.mean);
    // #then
    expect(means.reduce((sum, mean) => sum + mean, 0) / means.length).toBeCloseTo(measured, 0);
  });
});
