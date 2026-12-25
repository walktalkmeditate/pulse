import { describe, expect, it } from 'vitest';
import { moonPath, moonPhase, moonSaid, moonWas, phaseName } from './moon';

const noon = (day: string) => new Date(`${day}T12:00:00Z`);

describe('the moon', () => {
  it('knows its phase on days it is known', () => {
    // #given
    const days = ['2026-12-09', '2026-12-17', '2026-12-24', '2026-08-12', '2026-08-28'];
    // #when
    const phases = days.map((day) => phaseName(moonPhase(noon(day))));
    // #then
    expect(phases).toEqual(['new moon', 'first quarter', 'full moon', 'new moon', 'full moon']);
  });

  it('is lit on the right as it waxes and on the left as it wanes', () => {
    // #given
    const outerSweep = (phase: number) => moonPath(phase, 10, 10, 8).split('A')[1]?.split(' ')[4];
    // #then
    expect([outerSweep(0.2), outerSweep(0.8)]).toEqual(['1', '0']);
  });

  it('is said in a sentence', () => {
    // #given
    const said = ['2026-12-09', '2026-12-17', '2026-12-24', '2026-12-13'].map((day) => moonSaid(noon(day)));
    // #then
    expect(said).toEqual(['a new moon', 'the first quarter', 'a full moon', 'a waxing crescent']);
  });

  it('is said of a day gone by', () => {
    // #given
    const said = ['2026-12-09', '2026-12-17', '2026-12-24', '2026-12-13'].map((day) => moonWas(noon(day)));
    // #then
    expect(said).toEqual(['new', 'at first quarter', 'full', 'a waxing crescent']);
  });
});
