import { describe, expect, it } from 'vitest';
import { MOST_RINGS, Rings } from './rings';

describe('rings on the water', () => {
  it('spreads a heartbeat half a unit a second, and lets it go after five and a half', () => {
    // #given
    const rings = new Rings();
    rings.add(0, 0, 'beat', 10);
    // #then
    expect(rings.at(11)[0]?.reach).toBeCloseTo(0.5, 6);
    expect(rings.at(15.4)).toHaveLength(1);
    expect(rings.at(15.6)).toHaveLength(0);
  });

  it('never draws a ring stronger than its kind, and swells it in rather than flashing it', () => {
    // #given
    const rings = new Rings();
    rings.add(0, 0, 'beat', 0);
    // #when
    const strengths = Array.from({ length: 55 }, (_, i) => rings.at(i / 10)[0]?.strength ?? 0);
    const peak = Math.max(...strengths);
    // #then
    expect(peak).toBeLessThanOrEqual(0.85);
    expect(strengths[0]).toBe(0);
    expect(strengths.indexOf(peak)).toBeGreaterThanOrEqual(3);
  });

  it('lets the oldest ring go when there are too many', () => {
    // #given
    const rings = new Rings();
    for (let i = 0; i <= MOST_RINGS; i += 1) rings.add(i, 0, 'touch', 0);
    // #when
    const left = rings.at(0.5);
    // #then
    expect(left).toHaveLength(MOST_RINGS);
    expect(left[0]?.x).toBe(1);
  });

  it('bends a line only near a ring', () => {
    // #given
    const rings = new Rings();
    rings.add(0, 0, 'bell', 0);
    rings.at(2);
    // #then
    expect(rings.shift(1.1 + 0.05, 1.15, 0)).not.toBe(0);
    expect(rings.shift(2.5, 2.5, 0)).toBe(0);
    expect(rings.shift(0.4, 0.4, 0)).toBe(0);
  });
});
