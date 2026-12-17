import { describe, expect, it } from 'vitest';
import { guessHemisphere, seasonTint, TINTS } from './season';

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

describe('seasons', () => {
  it('uses each season’s own tint at its center', () => {
    expect(seasonTint('2026-01-15', 'north', 'light')).toBe(TINTS.light.winter);
    expect(seasonTint('2026-04-15', 'north', 'dark')).toBe(TINTS.dark.spring);
    expect(seasonTint('2026-07-15', 'north', 'light')).toBe(TINTS.light.summer);
    expect(seasonTint('2026-10-15', 'north', 'dark')).toBe(TINTS.dark.autumn);
  });

  it('turns the year around in the south', () => {
    expect(seasonTint('2026-07-15', 'south', 'light')).toBe(TINTS.light.winter);
    expect(seasonTint('2026-01-15', 'south', 'dark')).toBe(TINTS.dark.summer);
  });

  it('drifts between seasons rather than jumping', () => {
    const tint = seasonTint('2026-05-30', 'north', 'light');
    expect(tint).not.toBe(TINTS.light.spring);
    expect(tint).not.toBe(TINTS.light.summer);
    expect(seasonTint('2026-05-30', 'north', 'light')).toBe(tint);
  });

  it('blends across the new year', () => {
    const late = seasonTint('2026-12-31', 'north', 'dark');
    const early = seasonTint('2026-01-01', 'north', 'dark');
    expect(late).not.toBe(TINTS.dark.autumn);
    channels(late).forEach((value, i) => {
      expect(Math.abs(value - channels(early)[i]!)).toBeLessThanOrEqual(2);
    });
  });

  it('guesses the hemisphere from the time zone and defaults to north', () => {
    expect(guessHemisphere('Australia/Sydney')).toBe('south');
    expect(guessHemisphere('America/Argentina/Buenos_Aires')).toBe('south');
    expect(guessHemisphere('Pacific/Auckland')).toBe('south');
    expect(guessHemisphere('America/Sao_Paulo')).toBe('south');
    for (const zone of ['America/Buenos_Aires', 'America/Cordoba', 'America/Mendoza', 'America/Recife', 'America/Manaus', 'Asia/Jakarta', 'Indian/Antananarivo', 'Pacific/Port_Moresby']) {
      expect(guessHemisphere(zone), zone).toBe('south');
    }
    expect(guessHemisphere('Asia/Tokyo')).toBe('north');
    expect(guessHemisphere('Europe/London')).toBe('north');
    expect(guessHemisphere('')).toBe('north');
  });
});
