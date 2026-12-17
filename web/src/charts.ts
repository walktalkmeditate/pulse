import { el } from './dom';
import { sitHref } from './routes';
import type { Band, MissingKind, Weeks } from './types';

const SVG = 'http://www.w3.org/2000/svg';
const STEPS = 40;
const STEP_SECS = 30;
const PORTRAIT = { width: 860, height: 250, left: 56, right: 140, top: 10, bottom: 26 };
const WEEKS_BOX = { width: 860, height: 110, left: 44, right: 10, bottom: 22 };
const LABEL_GAP = 13;
const NARROW = 560;
const MONTH_ROOM = 20;
const DOT_REACH = 8;
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MISSING_WORDS: Record<MissingKind, string> = {
  noSettlingPoint: 'no settling point',
  tooShort: 'too short to say',
  noBreathData: 'no breath data',
};

export const PORTRAIT_LATER = 'A portrait appears after 3 sits.';

/** One practice's portrait: its median heart rate and middle half, step by step. */
export interface PortraitLine {
  name: string;
  ink: string;
  bands: (Band | null)[];
}

/** One of the measures charted week by week, in the units the page shows. */
export interface WeekMeasure {
  key: 'settlingSecs' | 'breathRate' | 'rmssdMs';
  label: string;
  unit: string;
  convert(value: number): number;
  text(converted: number): string;
}

export const WEEK_MEASURES: WeekMeasure[] = [
  {
    key: 'settlingSecs',
    label: 'settling',
    unit: 'minutes',
    convert: (v) => v / 60,
    text: (v) => `${v.toFixed(1)} min`,
  },
  {
    key: 'breathRate',
    label: 'breath rate',
    unit: 'per minute',
    convert: (v) => v,
    text: (v) => `${v.toFixed(1)} per minute`,
  },
  { key: 'rmssdMs', label: 'variability', unit: 'RMSSD, ms', convert: (v) => v, text: (v) => `${Math.round(v)} ms` },
];

/**
 * The first 20 minutes of a usual sit of `focus`, bold with its middle half,
 * over every other practice's median, faint, each named where it ends.
 */
export function portraitChart(focus: PortraitLine, others: PortraitLine[], width = PORTRAIT.width): HTMLElement {
  if (focus.bands.every((band) => band === null)) return el('div', { class: 'portrait' }, el('p', { class: 'later' }, PORTRAIT_LATER));
  const { height, left, top, bottom } = PORTRAIT;
  const narrow = width < NARROW;
  const right = narrow ? 96 : PORTRAIT.right;
  const all = [focus, ...others];
  const values = all.flatMap((line) => line.bands.flatMap((band) => (band ? [band.low, band.high] : [])));
  const low = Math.floor(Math.min(...values) - 2);
  const high = Math.ceil(Math.max(...values) + 2);
  const x = (step: number) => left + ((step + 0.5) / STEPS) * (width - left - right);
  const y = (bpm: number) => top + ((high - bpm) / (high - low)) * (height - top - bottom);
  const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, class: 'portrait-picture' });
  for (let bpm = Math.ceil(low / 5) * 5; bpm <= high; bpm += 5) {
    svg.append(
      svgEl('line', { x1: left - 4, x2: width - right, y1: y(bpm), y2: y(bpm), class: 'grid' }),
      svgText(String(bpm), { x: left - 8, y: y(bpm) + 3.5, class: 'tick', 'text-anchor': 'end' }),
    );
  }
  for (let minute = 0; minute <= 20; minute += 5) {
    svg.append(
      svgText(`${minute} min`, {
        x: left + (minute / 20) * (width - left - right),
        y: height - 6,
        class: 'tick',
        'text-anchor': 'middle',
      }),
    );
  }
  for (const line of others) {
    for (const run of runs(line.bands)) {
      svg.append(
        svgEl('path', {
          class: 'other-line',
          d: smoothPath(run.map(([step, band]) => [x(step), y(band.median)])),
          stroke: line.ink,
        }),
      );
    }
  }
  for (const run of runs(focus.bands)) {
    const upper = run.map(([step, band]): [number, number] => [x(step), y(band.high)]);
    const lower = run.map(([step, band]): [number, number] => [x(step), y(band.low)]).reverse();
    svg.append(
      svgEl('path', { class: 'band', d: `${straightPath([...upper, ...lower])}Z`, fill: focus.ink }),
      svgEl('path', {
        class: 'focus-line',
        d: smoothPath(run.map(([step, band]) => [x(step), y(band.median)])),
        stroke: focus.ink,
      }),
    );
  }
  const ends = all.flatMap((line, i) => {
    const last = lastStep(line.bands);
    return last === null ? [] : [{ i, line, y: y(line.bands[last]!.median) + 4 }];
  });
  const placed = [...ends].sort((a, b) => a.y - b.y);
  for (let k = 1; k < placed.length; k++) placed[k]!.y = Math.max(placed[k]!.y, placed[k - 1]!.y + LABEL_GAP);
  for (const end of ends) {
    svg.append(
      svgText(short(end.line.name, narrow ? 12 : 18), {
        x: x(STEPS - 1) + 8,
        y: end.y,
        class: end.i === 0 ? 'name focus' : 'name',
        fill: end.line.ink,
      }),
    );
  }
  const line = el('p', { class: 'picture-line' });
  svg.addEventListener('pointermove', (event) => {
    const at = pointIn(svg, event);
    if (!at) return;
    const step = Math.min(STEPS - 1, Math.max(0, Math.floor(((at.x - left) / (width - left - right)) * STEPS)));
    const band = focus.bands[step];
    line.textContent = band
      ? `at ${(step * STEP_SECS) / 60} min · usually ${Math.round(band.median)} bpm · middle half ${Math.round(band.low)}–${Math.round(band.high)}`
      : '';
  });
  svg.addEventListener('pointerleave', () => (line.textContent = ''));
  return el('div', { class: 'portrait' }, svg, line);
}

export interface WeeksLook {
  ink: string;
  /** The practice's first and last local dates, YYYY-MM-DD. */
  from: string;
  to: string;
  fileOf(startedAt: string): string | undefined;
  /** The chart's width in viewBox units, the page's width in pixels so text stays readable. */
  width?: number;
}

/**
 * One measure over the weeks: a faint dot per sit that opens it, a gentle line
 * through the weekly medians, and hollow marks along the top for sits the
 * measure is missing for. No best marks, no goal lines.
 */
export function weeksChart(weeks: Weeks, measure: WeekMeasure, look: WeeksLook): HTMLElement {
  const { left, right, bottom } = WEEKS_BOX;
  const width = look.width ?? WEEKS_BOX.width;
  const top = weeks.missing.length > 0 ? 22 : 10;
  const height = WEEKS_BOX.height;
  const first = dayOf(look.from);
  const span = Math.max(7, dayOf(look.to) - first);
  const x = (day: number) => left + ((day - first) / span) * (width - left - right);
  const values = [
    ...weeks.dots.map((d) => measure.convert(d.value)),
    ...weeks.line.flat().map((w) => measure.convert(w.median)),
  ];
  const [low, high] = padded(values);
  const y = (v: number) => top + ((high - v) / (high - low)) * (height - top - bottom);
  const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, class: 'weeks-picture' });
  for (const tick of values.length > 0 ? niceTicks(low, high) : []) {
    svg.append(
      svgEl('line', { x1: left - 2, x2: width, y1: y(tick), y2: y(tick), class: 'grid' }),
      svgText(String(tick), { x: left - 8, y: y(tick) + 3.5, class: 'tick', 'text-anchor': 'end' }),
    );
  }
  for (const [label, from, to] of monthSpans(first, first + span)) {
    if (x(to) - x(from) < MONTH_ROOM) continue;
    svg.append(svgText(label, { x: (x(from) + x(to)) / 2, y: height - 4, class: 'tick month', 'text-anchor': 'middle' }));
  }
  const dots = weeks.dots.map((dot) => ({
    dot,
    cx: x(dayOf(dot.startedAt)),
    cy: y(measure.convert(dot.value)),
  }));
  for (const { dot, cx, cy } of dots) {
    const shape = svgEl('circle', { cx, cy, r: 2.2, class: 'dot-mark', fill: look.ink });
    const file = look.fileOf(dot.startedAt);
    if (file) {
      const link = svgEl('a', { href: sitHref(file), class: 'dot' });
      link.append(shape, svgEl('circle', { cx, cy, r: DOT_REACH, class: 'dot-reach' }));
      svg.append(link);
    } else {
      svg.append(shape);
    }
  }
  const points = weeks.line.map((run) =>
    run.map((week) => ({ week, x: x(dayOf(week.week) + 3.5), y: y(measure.convert(week.median)) })),
  );
  for (const run of points.filter((r) => r.length > 1)) {
    svg.append(svgEl('path', { class: 'week-line', d: smoothPath(run.map((p) => [p.x, p.y])), stroke: look.ink }));
  }
  for (const missing of weeks.missing) {
    svg.append(svgEl('circle', { class: 'missing', cx: x(dayOf(missing.startedAt)), cy: 8, r: 2.6, stroke: look.ink }));
  }
  const kinds = (Object.keys(MISSING_WORDS) as MissingKind[]).filter((kind) => weeks.missing.some((m) => m.kind === kind));
  const line = el('p', { class: 'picture-line' });
  svg.addEventListener('pointermove', (event) => {
    const at = pointIn(svg, event);
    if (!at) return;
    const near = dots.find((d) => Math.hypot(d.cx - at.x, d.cy - at.y) <= DOT_REACH);
    if (near) {
      line.textContent = `${dateText(near.dot.startedAt)} · ${measure.text(measure.convert(near.dot.value))}`;
      return;
    }
    const nearest = points.flat().reduce<(typeof points)[number][number] | null>(
      (best, p) => (!best || Math.abs(p.x - at.x) < Math.abs(best.x - at.x) ? p : best),
      null,
    );
    line.textContent = nearest
      ? `week of ${dateText(nearest.week.week)} · median ${measure.text(measure.convert(nearest.week.median))} · ${nearest.week.count} ${nearest.week.count === 1 ? 'sit' : 'sits'}`
      : '';
  });
  svg.addEventListener('pointerleave', () => (line.textContent = ''));
  return el(
    'div',
    { class: 'weeks-chart' },
    el(
      'p',
      { class: 'chart-head' },
      el('span', { class: 'chart-label' }, measure.label),
      ' ',
      el('span', { class: 'chart-unit' }, measure.unit),
      kinds.length > 0 ? el('span', { class: 'chart-key' }, `○ ${kinds.map((kind) => MISSING_WORDS[kind]).join(' · ')}`) : null,
    ),
    svg,
    line,
  );
}

/** Days since 1970-01-01 of a date's own local day, from its first ten characters. */
function dayOf(date: string): number {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

/** "2 Nov". */
function dateText(date: string): string {
  const [, month, day] = date.slice(0, 10).split('-').map(Number) as [number, number, number];
  return `${day} ${MONTHS_SHORT[month - 1]}`;
}

/** Each month the days `from`..`to` touch, with the part of it they cover. */
function monthSpans(from: number, to: number): [string, number, number][] {
  const spans: [string, number, number][] = [];
  const start = new Date(from * 86_400_000);
  let year = start.getUTCFullYear();
  let month = start.getUTCMonth();
  for (;;) {
    const first = Date.UTC(year, month, 1) / 86_400_000;
    if (first > to) break;
    const next = Date.UTC(year, month + 1, 1) / 86_400_000;
    spans.push([MONTHS_SHORT[month]!, Math.max(first, from), Math.min(next - 1, to)]);
    month += 1;
    if (month === 12) {
      month = 0;
      year += 1;
    }
  }
  return spans;
}

function runs(bands: (Band | null)[]): [number, Band][][] {
  const out: [number, Band][][] = [];
  let run: [number, Band][] = [];
  bands.forEach((band, step) => {
    if (band) run.push([step, band]);
    else if (run.length) {
      out.push(run);
      run = [];
    }
  });
  if (run.length) out.push(run);
  return out;
}

function lastStep(bands: (Band | null)[]): number | null {
  for (let step = bands.length - 1; step >= 0; step--) if (bands[step]) return step;
  return null;
}

function padded(values: number[]): [number, number] {
  if (values.length === 0) return [0, 1];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = high > low ? (high - low) * 0.08 : 1;
  return [low - pad, high + pad];
}

/** Round values inside low..high, about three of them and never fewer than two. */
function niceTicks(low: number, high: number): number[] {
  const steps = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100];
  const fitting = steps.filter((s) => Math.floor(high / s) - Math.ceil(low / s) + 1 >= 2);
  const step = fitting.reduce(
    (best, s) => (Math.abs((high - low) / s - 3) < Math.abs((high - low) / best - 3) ? s : best),
    fitting[0] ?? steps[0]!,
  );
  const ticks: number[] = [];
  for (let v = Math.ceil(low / step) * step; v <= high; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

function short(name: string, most: number): string {
  const chars = Array.from(name);
  return chars.length > most ? `${chars.slice(0, most - 1).join('')}…` : name;
}

function straightPath(points: [number, number][]): string {
  return points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
}

/** A gentle curve through `points` (Catmull-Rom, as cubic Béziers). */
function smoothPath(points: [number, number][]): string {
  const at = (i: number) => points[Math.min(points.length - 1, Math.max(0, i))]!;
  let d = `M${points[0]![0].toFixed(1)} ${points[0]![1].toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]!.toFixed(1)} ${c1[1]!.toFixed(1)} ${c2[0]!.toFixed(1)} ${c2[1]!.toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

function svgEl(tag: string, attributes: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(SVG, tag) as SVGElement;
  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, typeof value === 'number' ? String(Math.round(value * 10) / 10) : value);
  }
  return node;
}

/** SVG text, always as text, never markup. */
function svgText(text: string, attributes: Record<string, string | number>): SVGElement {
  const node = svgEl('text', attributes);
  node.textContent = text;
  return node;
}

function pointIn(svg: SVGElement, event: MouseEvent): { x: number; y: number } | null {
  const rect = svg.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  const [, , width, height] = (svg.getAttribute('viewBox') ?? '0 0 1 1').split(' ').map(Number) as [number, number, number, number];
  return { x: ((event.clientX - rect.left) / rect.width) * width, y: ((event.clientY - rect.top) / rect.height) * height };
}
