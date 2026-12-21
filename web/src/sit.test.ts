import { describe, expect, it } from 'vitest';
import { dayName, metaLine } from './sit';

describe('the sit page', () => {
  it('says when, what, and how long in the sit’s own local time', () => {
    expect(metaLine('2026-12-17T06:40:00+09:00', 'zazen', 1200)).toBe(
      'Thursday 17 December 2026 · 6:40 am · zazen · 20 min',
    );
    expect(metaLine('2026-12-16T21:10:00-08:00', 'metta', 30)).toBe(
      'Wednesday 16 December 2026 · 9:10 pm · metta · <1 min',
    );
  });

  it('names a sit’s day in its own local time', () => {
    // #given
    const starts = ['2026-12-17T06:40:00+09:00', '2026-12-31T23:50:00-08:00'];
    // #when
    const days = starts.map(dayName);
    // #then
    expect(days).toEqual(['Thursday 17 December', 'Thursday 31 December']);
  });
});
