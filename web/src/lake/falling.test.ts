import { describe, expect, it } from 'vitest';
import { seasonOf } from '../season';
import { Falling } from './falling';

describe('what falls on the lake', () => {
  it('follows the season where you are', () => {
    // #given
    const days = ['2026-12-24', '2026-04-10', '2026-07-01', '2026-10-15'];
    // #then
    expect(days.map((day) => seasonOf(day, 'north'))).toEqual(['winter', 'spring', 'summer', 'autumn']);
    expect(days.map((day) => seasonOf(day, 'south'))).toEqual(['summer', 'autumn', 'winter', 'spring']);
  });

  it('lands on the water, spreads a small ring, and falls again from above', () => {
    // #given
    const falling = new Falling('winter');
    let landed = 0;
    // #when
    for (let now = 0; now < 40; now += 0.05) {
      falling.step(0.05, now);
      landed = Math.max(landed, falling.pieces.filter((piece) => piece.landedAt !== null).length);
      // #then
      expect(falling.pieces.every((piece) => piece.y >= 0)).toBe(true);
    }
    expect(landed).toBeGreaterThan(0);
    expect(falling.pieces.some((piece) => piece.y > 1)).toBe(true);
  });

  it('never lands in summer, when fireflies hover', () => {
    // #given
    const falling = new Falling('summer');
    // #when
    for (let now = 0; now < 20; now += 0.05) falling.step(0.05, now);
    // #then
    expect(falling.pieces.every((piece) => piece.landedAt === null && piece.y > 0)).toBe(true);
  });
});
