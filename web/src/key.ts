import { ringMinutes } from './closely';
import { el } from './dom';
import type { Opened } from './types';

const SVG = 'http://www.w3.org/2000/svg';
const COUNTS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const GLYPH_WIDTH = 18;
const GLYPH_HEIGHT = 14;

/** What a seal draws, which decides the lines of its key. */
export interface Marks {
  ringSecs: number;
  /** How many rings the seal has; none on the first visit, where the key is general. */
  rings: number | null;
  /** Breath dashes are drawn. */
  breath: boolean;
  /** Solid arcs of the heart are drawn, as on a seal without breath. */
  solid: boolean;
  /** Heartbeats were recorded, which give the rings their weight. */
  heart: boolean;
  inStep: boolean;
  settled: boolean;
  moved: boolean;
  /** The sit's practice; none on the first visit. */
  practice: string | null;
}

export const EVERY_MARK: Marks = {
  ringSecs: 300,
  rings: null,
  breath: true,
  solid: false,
  heart: true,
  inStep: true,
  settled: true,
  moved: true,
  practice: null,
};

export type Glyph = 'ring' | 'dash' | 'weight' | 'solid' | 'outline' | 'bold' | 'settle' | 'dot' | 'gap';

export interface KeyLine {
  glyph: Glyph;
  text: string;
}

/** The marks the sit's seal draws, read from the seal itself so the key never claims one it doesn't. */
export function marksOf(opened: Opened): Marks {
  const { seal } = opened;
  const strokes = new Set(seal.marks.map((mark) => mark.stroke));
  return {
    ringSecs: seal.ringSecs,
    rings: opened.rings.length,
    breath: strokes.has('breath') || strokes.has('inStep'),
    solid: strokes.has('heart'),
    heart: opened.reading.beats.length > 0,
    inStep: strokes.has('inStep'),
    settled: seal.settling !== null,
    moved: seal.movements.length > 0,
    practice: opened.summary.practice,
  };
}

/** How to read a seal with these marks: a line for each mark it has, describing and never grading. */
export function keyLines(marks: Marks): KeyLine[] {
  const count = marks.rings === null ? '' : `: ${COUNTS[marks.rings - 1] ?? marks.rings} here`;
  const lines: KeyLine[] = [
    { glyph: 'ring', text: `A ring for every ${ringMinutes(marks.ringSecs)} minutes, from the outside in${count}.` },
  ];
  if (marks.breath) {
    lines.push({ glyph: 'dash', text: 'A dash for every in-breath; the gap after it is the out-breath.' });
    if (marks.heart) lines.push({ glyph: 'weight', text: 'Heavier rings where your heart beat faster.' });
  } else if (marks.solid) {
    lines.push({
      glyph: 'solid',
      text: 'No breath was recorded, so each ring is a solid line, heavier where your heart beat faster.',
    });
  } else {
    const missing = marks.heart ? 'No full breath was recorded' : 'No heartbeat or full breath was recorded';
    lines.push({ glyph: 'outline', text: `${missing}, so only the rings’ outlines are drawn.` });
  }
  if (marks.inStep) lines.push({ glyph: 'bold', text: 'Bold where your heart and breath moved together.' });
  if (marks.settled) lines.push({ glyph: 'settle', text: 'A line where your heart settled.' });
  if (marks.moved) lines.push({ glyph: 'dot', text: 'A dot where you moved.' });
  const ink = marks.practice === null ? 'your practice’s' : `${marks.practice}’s`;
  lines.push({ glyph: 'gap', text: `The gap is where the hour hand was when you began. The ink is ${ink} color.` });
  return lines;
}

/** The key folded under `title`, each line beside a small drawing of its mark. */
export function sealKey(lines: KeyLine[], title: string): HTMLElement {
  const list = el('ul', {});
  for (const line of lines) list.append(el('li', {}, glyph(line.glyph), line.text));
  return el('details', { class: 'seal-key' }, el('summary', {}, title), list);
}

function glyph(kind: Glyph): SVGElement {
  const svg = shape('svg', {
    width: String(GLYPH_WIDTH),
    height: String(GLYPH_HEIGHT),
    viewBox: `0 0 ${GLYPH_WIDTH} ${GLYPH_HEIGHT}`,
    'aria-hidden': 'true',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-linecap': 'round',
  });
  const line = (y: number, width: number) =>
    shape('line', { x1: '3', y1: String(y), x2: '15', y2: String(y), 'stroke-width': String(width) });
  const parts: Record<Glyph, SVGElement[]> = {
    ring: [shape('circle', { cx: '9', cy: '7', r: '6', 'stroke-width': '1' })],
    dash: [line(7, 1.2)],
    weight: [line(4, 0.8), line(10, 2.4)],
    solid: [shape('path', { d: 'M3 11 A7 7 0 0 1 15 11', 'stroke-width': '2' })],
    outline: [shape('circle', { cx: '9', cy: '7', r: '6', 'stroke-width': '0.6', 'stroke-opacity': '0.5' })],
    bold: [line(7, 3.2)],
    settle: [shape('line', { x1: '9', y1: '1', x2: '9', y2: '13', 'stroke-width': '1' })],
    dot: [shape('circle', { cx: '9', cy: '7', r: '2', fill: 'currentColor', stroke: 'none' })],
    gap: [shape('path', { d: 'M5 11.5 A6 6 0 1 1 13 11.5', 'stroke-width': '1' })],
  };
  svg.append(...parts[kind]);
  return svg;
}

function shape(tag: string, attributes: Record<string, string>): SVGElement {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node as SVGElement;
}
