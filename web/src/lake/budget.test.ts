import { describe, expect, it } from 'vitest';
import { Budget } from './budget';

describe('the water’s budget', () => {
  it('stills the water after two seconds of slow frames', () => {
    // #given
    const budget = new Budget();
    // #when
    const early = Array.from({ length: 50 }, () => budget.frame(33)).at(-1);
    const later = Array.from({ length: 20 }, () => budget.frame(33)).at(-1);
    // #then
    expect([early, later]).toEqual(['moving', 'still']);
  });

  it('forgives a slow frame among quick ones', () => {
    // #given
    const budget = new Budget();
    // #when
    const said = Array.from({ length: 600 }, (_, i) => budget.frame(i % 10 === 0 ? 60 : 16));
    // #then
    expect(new Set(said)).toEqual(new Set(['moving']));
  });

  it('keeps the water still once it has been stilled, until it starts over', () => {
    // #given
    const budget = new Budget();
    for (let i = 0; i < 80; i += 1) budget.frame(33);
    // #when
    const after = Array.from({ length: 300 }, () => budget.frame(16)).at(-1);
    budget.restart();
    // #then
    expect([after, budget.frame(16)]).toEqual(['still', 'moving']);
  });

  it('doesn’t count the gap when a hidden tab comes back', () => {
    // #given
    const budget = new Budget();
    // #then
    expect(budget.frame(60_000)).toBe('moving');
  });
});
