import { describe, expect, it } from 'vitest';
import { fitLegend, legendPath } from './legend';

const byChars = (text: string) => Array.from(text).length;

describe('the legend', () => {
  it('keeps a note that fits', () => {
    expect(fitLegend('rain on the roof', 20, byChars)).toBe('rain on the roof');
    expect(fitLegend('', 20, byChars)).toBe('');
  });

  it('cuts a long note where it stops fitting and ends it with an ellipsis', () => {
    const fitted = fitLegend('the first ten minutes were all planning', 14, byChars);
    expect(fitted).toBe('the first ten…');
    expect(byChars(fitted)).toBeLessThanOrEqual(14);
  });

  it('never leaves a space before the ellipsis or splits a character', () => {
    expect(fitLegend('one two three', 9, byChars)).toBe('one two…');
    expect(fitLegend('🌧🌧🌧🌧🌧', 4, byChars)).toBe('🌧🌧🌧…');
  });

  it('runs clockwise from the start of the legend circle', () => {
    const d = legendPath({ radius: 0.494, start: 0, sweep: Math.PI * 1.5 });
    expect(d.startsWith('M0.9940 0.5000 A0.494 0.494 0 0 1')).toBe(true);
    expect(d.match(/A/g)).toHaveLength(2);
    expect(d.endsWith('0.5000 0.0060')).toBe(true);
  });
});
