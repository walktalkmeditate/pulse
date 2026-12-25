import { el, picture } from './dom';
import { moonPath, moonPhase, phaseName } from './lake/moon';
import { sitHref } from './routes';
import { type Hemisphere, seasonTint } from './season';
import type { Theme } from './theme';
import type { Listed, Listing } from './types';

export interface MonthGroup {
  label: string;
  sits: Listed[];
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MONTHS = [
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

/** Sits grouped by the month of their own local date, keeping the listing's newest-first order. */
export function byMonth(sits: Listed[]): MonthGroup[] {
  const groups: MonthGroup[] = [];
  for (const sit of sits) {
    const [year, month] = sit.summary.startedAt.split('-');
    const label = `${MONTHS[Number(month) - 1]} ${year}`;
    const last = groups[groups.length - 1];
    if (last?.label === label) last.sits.push(sit);
    else groups.push({ label, sits: [sit] });
  }
  return groups;
}

/** "Thu 17 · 6:40 am", in the sit's own local time. */
export function tileDate(startedAt: string): string {
  const [year, month, day] = startedAt.slice(0, 10).split('-').map(Number) as [number, number, number];
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${weekday} ${day} · ${clockTime(startedAt)}`;
}

export function clockTime(startedAt: string): string {
  const hour = Number(startedAt.slice(11, 13));
  const minute = startedAt.slice(14, 16);
  return `${hour % 12 || 12}:${minute} ${hour < 12 ? 'am' : 'pm'}`;
}

export function lengthText(secs: number): string {
  return secs < 60 ? '<1 min' : `${Math.round(secs / 60)} min`;
}

export interface WallLook {
  theme: Theme;
  hemisphere: Hemisphere;
  draw: (sit: Listed, theme: Theme) => string;
}

export function wallPage(listing: Listing, look: WallLook): HTMLElement {
  const page = el('section', { class: 'wall-page' });
  for (const group of byMonth(listing.sits)) {
    page.append(el('h2', { class: 'month' }, group.label));
    const grid = el('div', { class: 'wall' });
    for (const sit of group.sits) grid.append(tile(sit, look));
    page.append(grid);
  }
  if (listing.problems.length > 0) {
    const list = el('ul', { class: 'problems' });
    for (const problem of listing.problems) list.append(el('li', {}, problem));
    page.append(el('p', { class: 'problems-title' }, 'Couldn’t read:'), list);
  }
  return page;
}

function tile(sit: Listed, look: WallLook): HTMLElement {
  const about = `${sit.summary.practice} · ${lengthText(sit.summary.durationSecs)}`;
  const link = el(
    'a',
    { class: 'tile', href: sitHref(sit.file), 'aria-label': `${tileDate(sit.summary.startedAt)}, ${about}` },
    picture(look.draw(sit, look.theme), 'tile-seal'),
    el('span', { class: 'tile-date' }, moonOf(sit.summary.startedAt), tileDate(sit.summary.startedAt)),
    el('span', { class: 'tile-about', 'aria-hidden': 'true' }, about),
  );
  link.style.background = seasonTint(sit.summary.startedAt.slice(0, 10), look.hemisphere, look.theme);
  return link;
}

/** The moon of a sit's day, small enough to stand beside the date. */
function moonOf(startedAt: string): HTMLElement {
  const phase = moonPhase(new Date(startedAt));
  const moon = picture(
    `<svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="5"/><path d="${moonPath(phase, 6, 6, 5)}"/></svg>`,
    'tile-moon',
  );
  moon.dataset.phase = phaseName(phase);
  return moon;
}

/**
 * The home or practice page as built, kept while a sit is open: coming back is
 * instant and lands where you left it. A page built for another look, or
 * before the sits changed, is never handed back.
 */
export class KeptWall<T> {
  private kept: { page: T; look: string; scrollY: number } | null = null;

  keep(page: T, look: string, scrollY: number): void {
    this.kept = { page, look, scrollY };
  }

  take(look: string): { page: T; scrollY: number } | null {
    const kept = this.kept;
    this.kept = null;
    return kept && kept.look === look ? { page: kept.page, scrollY: kept.scrollY } : null;
  }

  forget(): void {
    this.kept = null;
  }
}
