// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PORTRAIT_LATER } from './charts';
import {
  exposureSeals,
  NO_SITS,
  type PracticeNumbers,
  practiceHover,
  practicePage,
  practiceRow,
  practices,
  usualLength,
} from './practices';
import type { Band, Listed, Listing, Measure, Weeks } from './types';

function sit(practice: string, day: number, durationSecs = 1200): Listed {
  const date = `2026-11-${String(day).padStart(2, '0')}`;
  return {
    file: `${date}_0640_${practice}.pulse.json`,
    summary: {
      startedAt: `${date}T06:40:00+09:00`,
      practice,
      durationSecs,
      settlingSecs: { measured: 300 + day },
      breathRate: { measured: 6 },
      rmssdMs: 'tooShort',
    },
    seal: { practice, day },
    curve: [day],
  } as unknown as Listed;
}

interface Asked {
  weeks: [string, Measure][][];
  portraits: (number | null)[][][];
}

function numbers(asked: Asked, failWeeks = false): PracticeNumbers {
  return {
    weeks: (points): Weeks => {
      asked.weeks.push(points);
      if (failWeeks) throw new Error('the weeks could not be counted');
      return { dots: [{ startedAt: points[0]![0], value: 300 }], line: [], missing: [] };
    },
    portrait: (curves): (Band | null)[] => {
      asked.portraits.push(curves);
      return curves.length >= 3 ? [{ median: 63, low: 61, high: 65 }] : [null];
    },
    ink: (name) => (name === 'zazen' ? '#7a5c36' : '#3e7f78'),
  };
}

function listing(sits: Listed[]): Listing {
  return { sits, problems: [] };
}

describe('practices', () => {
  it('are grouped by the exact name recorded, most sits first', () => {
    // #given
    const sits = [sit('zazen', 9), sit('Zazen', 8), sit('breath', 7), sit('zazen', 6), sit('breath', 5), sit('zazen', 4)];
    // #when
    const found = practices(listing(sits)).map((p) => [p.name, p.sits.length]);
    // #then
    expect(found).toEqual([
      ['zazen', 3],
      ['breath', 2],
      ['Zazen', 1],
    ]);
  });

  it('break a tie in number of sits by name', () => {
    // #given
    const sits = [sit('walking', 3), sit('breath', 2)];
    // #when
    const names = practices(listing(sits)).map((p) => p.name);
    // #then
    expect(names).toEqual(['breath', 'walking']);
  });

  it('say how many sits and how long they usually are', () => {
    // #given
    const [three] = practices(listing([sit('zazen', 3, 1200), sit('zazen', 2, 2400), sit('zazen', 1, 1800)]));
    const [one] = practices(listing([sit('metta', 1, 1200)]));
    // #when
    const hovers = [practiceHover(three!), practiceHover(one!)];
    // #then
    expect(usualLength(three!.sits)).toBe(1800);
    expect(hovers).toEqual(['3 sits · usually 30 min', '1 sit · usually 20 min']);
  });

  it('draw their long exposure from at most the 100 most recent sits', () => {
    // #given
    const sits = Array.from({ length: 120 }, (_, i) => sit('zazen', 1 + (i % 28)));
    const [zazen] = practices(listing(sits));
    // #when
    const seals = exposureSeals(zazen!);
    // #then
    expect(seals).toHaveLength(100);
    expect(seals[0]).toBe(sits[0]!.seal);
  });
});

describe('the practice row', () => {
  it('links each practice to its page, with its name as text', () => {
    // #given
    const name = 'metta & <b>kindness</b>';
    // #when
    const { element } = practiceRow(practices(listing([sit(name, 1), sit(name, 2)])), () => document.createElement('canvas'));
    // #then
    const link = element.querySelector('a.practice')!;
    expect(link.getAttribute('href')).toBe('#/practice/metta%20%26%20%3Cb%3Ekindness%3C%2Fb%3E');
    expect(link.querySelector('b')).toBeNull();
    expect(link.querySelector('.practice-name')?.textContent).toBe(`${name} · 2`);
    expect(link.querySelector('.practice-about')?.textContent).toBe('2 sits · usually 20 min');
  });

  it('paints each practice seal once the row is on the page', async () => {
    // #given
    const painted: string[] = [];
    const row = practiceRow(practices(listing([sit('zazen', 1), sit('breath', 2)])), (practice) => {
      painted.push(practice.name);
      return document.createElement('canvas');
    });
    // #when
    const before = [...painted];
    await row.paint();
    // #then
    expect(before).toEqual([]);
    expect(painted).toEqual(['breath', 'zazen']);
    expect(row.element.querySelectorAll('.practice-seal canvas')).toHaveLength(2);
  });

  it('paints one seal at a time, so the page can answer in between', async () => {
    // #given
    const painted: string[] = [];
    const row = practiceRow(practices(listing([sit('zazen', 1), sit('breath', 2), sit('metta', 3)])), (practice) => {
      painted.push(practice.name);
      return document.createElement('canvas');
    });
    // #when
    const painting = row.paint();
    const first = [...painted];
    await painting;
    // #then
    expect(first).toEqual(['breath']);
    expect(painted).toEqual(['breath', 'metta', 'zazen']);
  });

  it('keeps the name as the link when a seal cannot be drawn, and says why', () => {
    // #given
    const row = practiceRow(practices(listing([sit('zazen', 1)])), () => {
      throw new Error('out of memory');
    });
    // #when
    row.paint();
    // #then
    const link = row.element.querySelector('a.practice')!;
    expect(link.querySelector('canvas')).toBeNull();
    expect(link.querySelector('.practice-name')?.textContent).toBe('zazen · 1');
    expect(link.querySelector('.practice-seal')?.getAttribute('title')).toBe('out of memory');
  });

  it('is empty when there are no sits', () => {
    // #given
    const none = practices(listing([]));
    // #when
    const { element } = practiceRow(none, () => document.createElement('canvas'));
    // #then
    expect(element.children).toHaveLength(0);
  });
});

const LOOK = {
  theme: 'light' as const,
  hemisphere: 'north' as const,
  draw: () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>',
  seal: () => document.createElement('canvas'),
  numbers: numbers({ weeks: [], portraits: [] }),
  chartWidth: 860,
};

describe('a practice page', () => {
  it('heads with its seal, its name, and how many sits since when', () => {
    // #given
    const list = practices(listing([sit('zazen', 9, 1200), sit('zazen', 5, 2400), sit('zazen', 2, 1800)]));
    // #when
    const { element } = practicePage(list, 'zazen', LOOK);
    // #then
    expect(element.querySelector('.practice-title')?.textContent).toBe('zazen');
    expect(element.querySelector('.practice-meta')?.textContent).toBe('3 sits since November 2026 · usually 30 minutes');
    expect(element.querySelector('.practice-head .sentence')?.textContent).toBe(
      'Your last 3 zazen sits, drawn faintly over one another.',
    );
  });

  it('paints its large seal once it is on the page', () => {
    // #given
    const list = practices(listing([sit('zazen', 9)]));
    // #when
    const page = practicePage(list, 'zazen', LOOK);
    const before = page.element.querySelectorAll('.practice-head canvas').length;
    page.paint();
    // #then
    expect(before).toBe(0);
    expect(page.element.querySelectorAll('.practice-head canvas')).toHaveLength(1);
    expect(page.element.querySelector('.practice-head .sentence')?.textContent).toBe(
      'Your one zazen sit, drawn faintly.',
    );
  });

  it('shows its sits as a wall', () => {
    // #given
    const list = practices(listing([sit('zazen', 9), sit('zazen', 5), sit('breath', 4)]));
    // #when
    const { element } = practicePage(list, 'zazen', LOOK);
    // #then
    expect(element.querySelectorAll('.wall .tile')).toHaveLength(2);
  });

  it('keeps an odd name as text', () => {
    // #given
    const name = '<img src=x onerror=alert(1)>';
    const list = practices(listing([sit(name, 9)]));
    // #when
    const { element } = practicePage(list, name, LOOK);
    // #then
    expect(element.querySelector('img')).toBeNull();
    expect(element.querySelector('.practice-title')?.textContent).toBe(name);
  });

  it('says so when no sits of the practice are left', () => {
    // #given
    const list = practices(listing([sit('zazen', 9)]));
    // #when
    const { element } = practicePage(list, 'kinhin', LOOK);
    // #then
    expect(element.textContent).toBe(NO_SITS);
  });

  it('shows its first 20 minutes beside every other practice', () => {
    // #given
    const asked: Asked = { weeks: [], portraits: [] };
    const list = practices(listing([sit('zazen', 9), sit('zazen', 5), sit('zazen', 2), sit('breath', 4), sit('breath', 3), sit('breath', 1)]));
    // #when
    const { element } = practicePage(list, 'zazen', { ...LOOK, numbers: numbers(asked) });
    // #then
    expect(asked.portraits).toEqual([[[9], [5], [2]], [[4], [3], [1]]]);
    expect(element.querySelector('.portrait-part .sentence')?.textContent).toBe(
      'Your heart rate over the first 20 minutes of a usual zazen sit, beside your other practices.',
    );
    expect(element.querySelectorAll('.portrait path.focus-line')).toHaveLength(1);
    expect(element.querySelectorAll('.portrait path.other-line')).toHaveLength(1);
  });

  it('waits for three sits before drawing a portrait', () => {
    // #given
    const list = practices(listing([sit('zazen', 9), sit('zazen', 5)]));
    // #when
    const { element } = practicePage(list, 'zazen', LOOK);
    // #then
    expect(element.querySelector('.portrait')?.textContent).toBe(PORTRAIT_LATER);
  });

  it('charts how its sits settled, breathed and varied, week by week', () => {
    // #given
    const asked: Asked = { weeks: [], portraits: [] };
    const list = practices(listing([sit('zazen', 9), sit('zazen', 5)]));
    // #when
    const { element } = practicePage(list, 'zazen', { ...LOOK, numbers: numbers(asked) });
    // #then
    expect(asked.weeks).toEqual([
      [
        ['2026-11-09T06:40:00+09:00', { measured: 309 }],
        ['2026-11-05T06:40:00+09:00', { measured: 305 }],
      ],
      [
        ['2026-11-09T06:40:00+09:00', { measured: 6 }],
        ['2026-11-05T06:40:00+09:00', { measured: 6 }],
      ],
      [
        ['2026-11-09T06:40:00+09:00', 'tooShort'],
        ['2026-11-05T06:40:00+09:00', 'tooShort'],
      ],
    ]);
    expect(element.querySelector('.weeks-part .sentence')?.textContent).toBe(
      'How your zazen sits settled, breathed and varied, week by week.',
    );
    expect(element.querySelectorAll('.weeks-chart')).toHaveLength(3);
    expect(element.querySelector('.weeks-chart a.dot')?.getAttribute('href')).toBe('#/sit/2026-11-09_0640_zazen.pulse.json');
  });

  it('draws its charts at the width the page has', () => {
    // #given
    const list = practices(listing([sit('zazen', 9), sit('zazen', 5), sit('zazen', 2)]));
    // #when
    const { element } = practicePage(list, 'zazen', { ...LOOK, chartWidth: 360 });
    // #then
    const widths = [...element.querySelectorAll('.portrait svg, .weeks-chart svg')].map((svg) => svg.getAttribute('viewBox')?.split(' ')[2]);
    expect(widths).toEqual(['360', '360', '360', '360']);
  });

  it('says why a chart could not be drawn, and draws the rest', () => {
    // #given
    const list = practices(listing([sit('zazen', 9), sit('zazen', 5), sit('zazen', 2)]));
    // #when
    const { element } = practicePage(list, 'zazen', { ...LOOK, numbers: numbers({ weeks: [], portraits: [] }, true) });
    // #then
    expect(element.querySelector('.weeks-part')?.textContent).toContain('the weeks could not be counted');
    expect(element.querySelectorAll('.portrait path.focus-line')).toHaveLength(1);
    expect(element.querySelectorAll('.wall .tile')).toHaveLength(3);
  });
});
