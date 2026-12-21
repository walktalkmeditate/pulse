import { type Closely, readClosely } from './closely';
import { el, picture } from './dom';
import type { Kind } from './downloads';
import { keyLines, marksOf, sealKey } from './key';
import { fitLegend, LEGEND_FONT, LEGEND_FONT_SIZE, legendPath } from './legend';
import type { Theme } from './theme';
import type { Legend, Opened, Row } from './types';
import { clockTime, lengthText } from './wall';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SVG = 'http://www.w3.org/2000/svg';

/** "Thursday 17 December 2026 · 6:40 am · zazen · 20 min", in the sit's own local time. */
export function metaLine(startedAt: string, practice: string, durationSecs: number): string {
  const date = `${dayName(startedAt)} ${startedAt.slice(0, 4)}`;
  return `${date} · ${clockTime(startedAt)} · ${practice} · ${lengthText(durationSecs)}`;
}

/** "Thursday 17 December", the sit's day in its own local time. */
export function dayName(startedAt: string): string {
  const [year, month, day] = startedAt.slice(0, 10).split('-').map(Number) as [number, number, number];
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${weekday} ${day} ${MONTHS[month - 1]}`;
}

export interface SitLook {
  theme: Theme;
  draw: (opened: Opened, theme: Theme) => string;
  measure: (text: string) => number;
  closely: Closely;
}

export interface SitActions {
  download(kind: Kind): void;
  downloadSession(): void;
  /** Settles once the sit is in the trash or the page has said why it isn't. */
  remove(): Promise<void>;
}

/** The note as it runs around this sit's cover. */
export function legendText(opened: Opened, measure: (text: string) => number): string {
  const note = opened.seal.caption.note ?? '';
  return fitLegend(note, opened.legend.sweep * opened.legend.radius, measure);
}

export function sitPage(opened: Opened, look: SitLook, actions: SitActions): HTMLElement {
  const { summary, seal } = opened;
  const cover = picture(look.draw(opened, look.theme), 'cover');
  addLegend(cover, opened.legend, legendText(opened, look.measure));
  const { coverLine, section } = readClosely(opened, cover, look.closely);
  return el(
    'article',
    { class: 'sit-page' },
    cover,
    coverLine,
    el('p', { class: 'meta' }, metaLine(summary.startedAt, summary.practice, summary.durationSecs)),
    seal.caption.note ? el('p', { class: 'note' }, seal.caption.note) : null,
    sealKey(keyLines(marksOf(opened)), 'How to read this seal'),
    section,
    details(opened.rows),
    keep(actions),
  );
}

function addLegend(cover: HTMLElement, legend: Legend, text: string): void {
  const svg = cover.querySelector('svg');
  if (!svg || !text) return;
  const ink = svg.querySelector('g')?.getAttribute('stroke') ?? 'currentColor';
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('id', 'legend');
  path.setAttribute('d', legendPath(legend));
  path.setAttribute('fill', 'none');
  const defs = document.createElementNS(SVG, 'defs');
  defs.append(path);
  const along = document.createElementNS(SVG, 'textPath');
  along.setAttribute('href', '#legend');
  along.textContent = text;
  const label = document.createElementNS(SVG, 'text');
  label.setAttribute('font-family', LEGEND_FONT);
  label.setAttribute('font-style', 'italic');
  label.setAttribute('font-size', String(LEGEND_FONT_SIZE));
  label.setAttribute('fill', ink);
  label.setAttribute('fill-opacity', '0.85');
  label.append(along);
  svg.append(defs, label);
}

function details(rows: Row[]): HTMLElement {
  const table = el('table', { class: 'rows' });
  for (const row of rows) {
    table.append(
      el(
        'tr',
        {},
        el('td', { class: 'label' }, row.label),
        el('td', {}, row.value, row.explanation ? el('span', { class: 'why' }, row.explanation) : null),
      ),
    );
  }
  return el('details', { class: 'details' }, el('summary', {}, 'Details'), table);
}

function keep(actions: SitActions): HTMLElement {
  const button = (label: string, run: () => void, className = 'link') => {
    const node = el('button', { class: className, type: 'button' }, label);
    node.addEventListener('click', run);
    return node;
  };
  const remove = button(
    'delete this sit…',
    async () => {
      remove.disabled = true;
      try {
        await actions.remove();
      } finally {
        remove.disabled = false;
      }
    },
    'link quiet',
  );
  return el(
    'section',
    { class: 'keep' },
    el('h3', {}, 'Keep'),
    el(
      'p',
      {},
      button('seal as PNG', () => actions.download('seal')),
      button('with its words', () => actions.download('words')),
      button('plotter SVG', () => actions.download('plotter')),
      button('hanko', () => actions.download('hanko')),
      button('session file', () => actions.downloadSession()),
    ),
    el('p', {}, remove),
  );
}
