// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { byMonth, KeptWall, lengthText, tileDate, wallPage } from './wall';
import type { Listed } from './types';

function sit(file: string, startedAt: string): Listed {
  return { file, summary: { startedAt, practice: 'zazen', durationSecs: 1200 }, seal: {} } as unknown as Listed;
}

describe('the seal wall', () => {
  it('groups sits by the month they were sat in, newest first', () => {
    const groups = byMonth([
      sit('c', '2026-12-17T06:40:00+09:00'),
      sit('b', '2026-12-01T00:10:00-08:00'),
      sit('a', '2026-11-30T23:50:00-08:00'),
    ]);
    expect(groups.map((g) => [g.label, g.sits.map((s) => s.file)])).toEqual([
      ['December 2026', ['c', 'b']],
      ['November 2026', ['a']],
    ]);
  });

  it('dates each tile in the sit’s own local time', () => {
    expect(tileDate('2026-12-17T06:40:00+09:00')).toBe('Thu 17 · 6:40 am');
    expect(tileDate('2026-12-16T21:10:00-08:00')).toBe('Wed 16 · 9:10 pm');
    expect(tileDate('2026-12-16T00:05:00Z')).toBe('Wed 16 · 12:05 am');
    expect(tileDate('2026-12-16T12:00:00+00:00')).toBe('Wed 16 · 12:00 pm');
  });

  it('says how long a sit was the way captions do', () => {
    expect(lengthText(1199.6)).toBe('20 min');
    expect(lengthText(59)).toBe('<1 min');
    expect(lengthText(90)).toBe('2 min');
  });
});

describe('a tile', () => {
  it('has the moon of its day beside the date', () => {
    // #given
    const sits = [sit('full', '2026-12-24T06:40:00+09:00'), sit('new', '2026-12-09T06:40:00+09:00')];
    const page = wallPage({ sits, problems: [] }, { theme: 'dark', hemisphere: 'north', draw: () => '<svg></svg>' });
    // #when
    const moons = [...page.querySelectorAll('.tile-date .tile-moon')].map((moon) => moon.getAttribute('data-phase'));
    // #then
    expect(moons).toEqual(['full moon', 'new moon']);
    expect(page.querySelector('.tile-date')?.textContent).toBe('Thu 24 · 6:40 am');
  });
});

describe('the kept wall', () => {
  const wall = { id: 'wall' };

  it('comes back as it was, at the place you left it', () => {
    const kept = new KeptWall<typeof wall>();
    kept.keep(wall, 'dark|north', 6000);
    expect(kept.take('dark|north')).toEqual({ page: wall, scrollY: 6000 });
    expect(kept.take('dark|north')).toBeNull();
  });

  it('is built again when the look changed', () => {
    const kept = new KeptWall<typeof wall>();
    kept.keep(wall, 'dark|north', 6000);
    expect(kept.take('light|north')).toBeNull();
  });

  it('is built again after the sits changed', () => {
    const kept = new KeptWall<typeof wall>();
    kept.keep(wall, 'dark|north', 6000);
    kept.forget();
    expect(kept.take('dark|north')).toBeNull();
  });
});
