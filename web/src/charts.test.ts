// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PORTRAIT_LATER, portraitChart, WEEK_MEASURES, weeksChart } from './charts';
import type { Band, Weeks } from './types';

function bands(median: (step: number) => number | null): (Band | null)[] {
  return Array.from({ length: 40 }, (_, step) => {
    const m = median(step);
    return m === null ? null : { median: m, low: m - 2, high: m + 2 };
  });
}

function sized(svg: SVGSVGElement): SVGSVGElement {
  const [, , width, height] = svg.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0 }) as DOMRect;
  return svg;
}

function point(svg: SVGSVGElement, x: number, y: number): void {
  svg.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true }));
}

const ZAZEN = { name: 'zazen', ink: '#7a5c36', bands: bands((step) => 73 - step / 4) };
const BREATH = { name: 'breath', ink: '#3e7f78', bands: bands((step) => 75 - step / 3) };

describe('a practice portrait', () => {
  it('draws this practice bold with its middle half, and the others faint', () => {
    // #given
    const others = [BREATH];
    // #when
    const chart = portraitChart(ZAZEN, others);
    // #then
    expect(chart.querySelectorAll('path.focus-line')).toHaveLength(1);
    expect(chart.querySelectorAll('path.band')).toHaveLength(1);
    expect(chart.querySelectorAll('path.other-line')).toHaveLength(1);
    expect([...chart.querySelectorAll('text.name')].map((t) => t.textContent)).toEqual(['zazen', 'breath']);
  });

  it('leaves out the moments fewer than three sits reach', () => {
    // #given
    const gappy = { ...ZAZEN, bands: bands((step) => (step >= 10 && step < 14 ? null : 70)) };
    // #when
    const chart = portraitChart(gappy, []);
    // #then
    expect(chart.querySelectorAll('path.focus-line')).toHaveLength(2);
  });

  it('reads the moment under the pointer', () => {
    // #given
    const chart = portraitChart(ZAZEN, [BREATH]);
    document.body.replaceChildren(chart);
    const svg = sized(chart.querySelector('svg')!);
    // #when
    point(svg, 56 + (8.25 / 40) * 720, 100);
    // #then
    expect(chart.querySelector('.picture-line')?.textContent).toBe('at 4 min · usually 71 bpm · middle half 69–73');
  });

  it('keeps the practice names apart where their lines end close together', () => {
    // #given
    const close = { name: 'metta', ink: '#9a6420', bands: bands((step) => 73.2 - step / 4) };
    // #when
    const chart = portraitChart(ZAZEN, [close]);
    // #then
    const heights = [...chart.querySelectorAll('text.name')].map((t) => Number(t.getAttribute('y')));
    expect(Math.abs(heights[0]! - heights[1]!)).toBeGreaterThanOrEqual(13);
  });

  it('draws at the width it is given, shortening long names on a narrow screen', () => {
    // #given
    const long = { ...BREATH, name: 'metta & <b>kindness</b>' };
    // #when
    const chart = portraitChart(ZAZEN, [long], 360);
    // #then
    expect(chart.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 360 250');
    expect([...chart.querySelectorAll('text.name')].map((n) => n.textContent)).toEqual(['zazen', 'metta & <b>…']);
  });

  it('waits for three sits', () => {
    // #given
    const young = { ...ZAZEN, bands: bands(() => null) };
    // #when
    const chart = portraitChart(young, [BREATH]);
    // #then
    expect(chart.textContent).toBe(PORTRAIT_LATER);
    expect(chart.querySelector('svg')).toBeNull();
  });
});

const SETTLING = WEEK_MEASURES[0]!;
const WEEKS: Weeks = {
  dots: [
    { startedAt: '2026-11-02T07:00:00+09:00', value: 330 },
    { startedAt: '2026-11-04T07:00:00+09:00', value: 300 },
    { startedAt: '2026-11-25T07:00:00+09:00', value: 360 },
  ],
  line: [
    [
      { week: '2026-11-02', median: 315, count: 2 },
      { week: '2026-11-09', median: 315, count: 0 },
    ],
    [{ week: '2026-11-23', median: 360, count: 1 }],
  ],
  missing: [
    { startedAt: '2026-11-05T07:00:00+09:00', kind: 'noSettlingPoint' },
    { startedAt: '2026-11-06T07:00:00+09:00', kind: 'tooShort' },
  ],
};
const LOOK = {
  ink: '#7a5c36',
  from: '2026-11-02',
  to: '2026-11-25',
  fileOf: (startedAt: string) => `${startedAt.slice(0, 10)}_0700_zazen.pulse.json`,
};

describe('a practice over the weeks', () => {
  it('has a dot for every sit, each opening that sit', () => {
    // #given
    const weeks = WEEKS;
    // #when
    const chart = weeksChart(weeks, SETTLING, LOOK);
    // #then
    const links = [...chart.querySelectorAll('a.dot')].map((a) => a.getAttribute('href'));
    expect(links).toEqual([
      '#/sit/2026-11-02_0700_zazen.pulse.json',
      '#/sit/2026-11-04_0700_zazen.pulse.json',
      '#/sit/2026-11-25_0700_zazen.pulse.json',
    ]);
  });

  it('runs a line through the weekly medians, broken where sits stopped', () => {
    // #given
    const weeks = WEEKS;
    // #when
    const chart = weeksChart(weeks, SETTLING, LOOK);
    // #then
    expect(chart.querySelectorAll('path.week-line')).toHaveLength(1);
    expect(chart.querySelectorAll('circle:not(.missing):not(.dot-mark):not(.dot-reach)')).toHaveLength(0);
  });

  it('marks its scale at least twice however little the measure moved', () => {
    // #given
    const still: Weeks = {
      dots: [
        { startedAt: '2026-11-02T07:00:00+09:00', value: 330 },
        { startedAt: '2026-11-09T07:00:00+09:00', value: 345 },
      ],
      line: [],
      missing: [],
    };
    // #when
    const chart = weeksChart(still, SETTLING, LOOK);
    // #then
    expect(chart.querySelectorAll('text.tick:not(.month)').length).toBeGreaterThanOrEqual(2);
  });

  it('marks sits without the measure along the top, with a key', () => {
    // #given
    const weeks = WEEKS;
    // #when
    const chart = weeksChart(weeks, SETTLING, LOOK);
    // #then
    expect(chart.querySelectorAll('circle.missing')).toHaveLength(2);
    expect(chart.querySelector('.chart-head .chart-key')?.textContent).toBe('○ no settling point · too short to say');
    expect(chart.querySelector('svg text.key')).toBeNull();
  });

  it('leaves out the scale when no sit has the measure', () => {
    // #given
    const none: Weeks = { dots: [], line: [], missing: WEEKS.missing };
    // #when
    const chart = weeksChart(none, SETTLING, LOOK);
    // #then
    expect(chart.querySelectorAll('text.tick:not(.month), line.grid')).toHaveLength(0);
    expect(chart.querySelectorAll('circle.missing')).toHaveLength(2);
  });

  it('leaves out a month label with no room, so labels never touch', () => {
    // #given
    const year = { ...LOOK, from: '2026-01-01', to: '2026-11-02', width: 360 };
    // #when
    const chart = weeksChart(WEEKS, SETTLING, year);
    // #then
    expect([...chart.querySelectorAll('text.month')].map((t) => t.textContent)).toEqual([
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct',
    ]);
  });

  it('draws at the width it is given, for a narrow screen', () => {
    // #given
    const narrow = { ...LOOK, width: 360 };
    // #when
    const chart = weeksChart(WEEKS, SETTLING, narrow);
    // #then
    expect(chart.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 360 110');
  });

  it('shows only dots before there are two weeks', () => {
    // #given
    const early: Weeks = { dots: WEEKS.dots.slice(0, 2), line: [], missing: [] };
    // #when
    const chart = weeksChart(early, SETTLING, LOOK);
    // #then
    expect(chart.querySelectorAll('path.week-line')).toHaveLength(0);
    expect(chart.querySelectorAll('a.dot')).toHaveLength(2);
    expect(chart.querySelector('.chart-key')).toBeNull();
  });

  it('reads the sit or the week under the pointer', () => {
    // #given
    const chart = weeksChart(WEEKS, SETTLING, LOOK);
    document.body.replaceChildren(chart);
    const svg = sized(chart.querySelector('svg')!);
    const dot = chart.querySelector('a.dot circle')!;
    const week = 44 + (3.5 / 23) * 806;
    // #when
    point(svg, Number(dot.getAttribute('cx')), Number(dot.getAttribute('cy')));
    const onDot = chart.querySelector('.picture-line')?.textContent;
    point(svg, week, 2);
    const onWeek = chart.querySelector('.picture-line')?.textContent;
    // #then
    expect(onDot).toBe('2 Nov · 5.5 min');
    expect(onWeek).toBe('week of 2 Nov · median 5.3 min · 2 sits');
  });

  it('is labeled with its measure and the months it spans', () => {
    // #given
    const weeks = WEEKS;
    // #when
    const chart = weeksChart(weeks, SETTLING, LOOK);
    // #then
    expect(chart.querySelector('.chart-head .chart-label')?.textContent).toBe('settling');
    expect(chart.querySelector('.chart-head .chart-unit')?.textContent).toBe('minutes');
    expect(chart.querySelector('svg text.label')).toBeNull();
    expect([...chart.querySelectorAll('text.month')].map((t) => t.textContent)).toEqual(['Nov']);
  });
});
