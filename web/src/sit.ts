import { el, picture } from './dom';
import type { Theme } from './theme';
import type { Opened } from './types';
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

/** "Thursday 17 December 2026 · 6:40 am · zazen · 20 min", in the sit's own local time. */
export function metaLine(startedAt: string, practice: string, durationSecs: number): string {
  const [year, month, day] = startedAt.slice(0, 10).split('-').map(Number) as [number, number, number];
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  const date = `${weekday} ${day} ${MONTHS[month - 1]} ${year}`;
  return `${date} · ${clockTime(startedAt)} · ${practice} · ${lengthText(durationSecs)}`;
}

export interface SitLook {
  theme: Theme;
  draw: (opened: Opened, theme: Theme) => string;
}

export function sitPage(opened: Opened, look: SitLook): HTMLElement {
  const { summary, seal } = opened;
  return el(
    'article',
    { class: 'sit-page' },
    picture(look.draw(opened, look.theme), 'cover'),
    el('p', { class: 'meta' }, metaLine(summary.startedAt, summary.practice, summary.durationSecs)),
    seal.caption.note ? el('p', { class: 'note' }, seal.caption.note) : null,
  );
}
