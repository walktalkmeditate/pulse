import { el } from './dom';
import { practiceHref } from './routes';
import type { Hemisphere } from './season';
import type { Theme } from './theme';
import type { Listed, Listing, Seal } from './types';
import { lengthText, MONTHS, wallPage } from './wall';

export const MOST_RECENT = 100;
export const NO_SITS = 'There are no sits of this practice here anymore.';

/** A practice and its sits, newest first, as the listing has them. */
export interface Practice {
  name: string;
  sits: Listed[];
}

/** Sits grouped by the exact practice name recorded, most sits first, then by name. */
export function practices(listing: Listing): Practice[] {
  const groups = new Map<string, Listed[]>();
  for (const sit of listing.sits) {
    const name = sit.summary.practice;
    groups.set(name, [...(groups.get(name) ?? []), sit]);
  }
  return [...groups]
    .map(([name, sits]) => ({ name, sits }))
    .sort((a, b) => b.sits.length - a.sits.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** The median length of the sits, in seconds. */
export function usualLength(sits: Listed[]): number {
  const lengths = sits.map((s) => s.summary.durationSecs).sort((a, b) => a - b);
  const middle = Math.floor(lengths.length / 2);
  return lengths.length % 2 ? lengths[middle]! : (lengths[middle - 1]! + lengths[middle]!) / 2;
}

/** "66 sits · usually 20 min". */
export function practiceHover(practice: Practice): string {
  const count = practice.sits.length;
  return `${count} ${count === 1 ? 'sit' : 'sits'} · usually ${lengthText(usualLength(practice.sits))}`;
}

/** The seals a practice's long exposure is drawn from: its most recent sits. */
export function exposureSeals(practice: Practice): Seal[] {
  return practice.sits.slice(0, MOST_RECENT).map((sit) => sit.seal);
}

/**
 * The row of practice seals above the wall. The seals are painted by `paint`,
 * once the row is on the page, so the wall never waits for them.
 */
export function practiceRow(
  list: Practice[],
  draw: (practice: Practice) => HTMLElement,
): { element: HTMLElement; paint: () => void } {
  const element = el('nav', { class: 'practices', 'aria-label': 'Practices' });
  const holders: [Practice, HTMLElement][] = [];
  for (const practice of list) {
    const holder = el('div', { class: 'practice-seal' });
    holders.push([practice, holder]);
    element.append(
      el(
        'a',
        { class: 'practice', href: practiceHref(practice.name), 'aria-label': `${practice.name}, ${practiceHover(practice)}` },
        holder,
        el('span', { class: 'practice-name' }, `${practice.name} · ${practice.sits.length}`),
        el('span', { class: 'practice-about', 'aria-hidden': 'true' }, practiceHover(practice)),
      ),
    );
  }
  const paint = () => {
    for (const [practice, holder] of holders) {
      try {
        holder.replaceChildren(draw(practice));
      } catch (err) {
        holder.setAttribute('title', err instanceof Error ? err.message : String(err));
      }
    }
  };
  return { element, paint };
}

export interface PracticeLook {
  theme: Theme;
  hemisphere: Hemisphere;
  draw: (sit: Listed, theme: Theme) => string;
  seal: (practice: Practice) => HTMLElement;
}

/**
 * The page of the practice called `name`, one of `list`: its long exposure,
 * large, and its sits as a wall. The seal is painted by `paint`, once the page
 * is showing.
 */
export function practicePage(
  list: Practice[],
  name: string,
  look: PracticeLook,
): { element: HTMLElement; paint: () => void } {
  const practice = list.find((p) => p.name === name);
  if (!practice) return { element: el('p', { class: 'notice' }, NO_SITS), paint: () => {} };
  const holder = el('div', { class: 'practice-seal large' });
  const count = practice.sits.length;
  const used = Math.min(count, MOST_RECENT);
  const [year, month] = practice.sits[count - 1]!.summary.startedAt.split('-');
  const since = `${MONTHS[Number(month) - 1]} ${year}`;
  const meta = `${count} ${count === 1 ? 'sit' : 'sits'} since ${since} · usually ${minutes(usualLength(practice.sits))}`;
  const sentence =
    used === 1
      ? `Your one ${name} sit, drawn faintly.`
      : `Your last ${used} ${name} sits, drawn faintly over one another.`;
  const head = el(
    'div',
    { class: 'practice-head' },
    holder,
    el(
      'div',
      { class: 'practice-words' },
      el('h1', { class: 'practice-title' }, name),
      el('p', { class: 'practice-meta' }, meta),
      el('p', { class: 'sentence' }, sentence),
    ),
  );
  const element = el('article', { class: 'practice-page' }, head, wallPage({ sits: practice.sits, problems: [] }, look));
  const paint = () => {
    try {
      holder.replaceChildren(look.seal(practice));
    } catch (err) {
      holder.replaceChildren(el('p', { class: 'notice small' }, err instanceof Error ? err.message : String(err)));
    }
  };
  return { element, paint };
}

function minutes(secs: number): string {
  const count = Math.max(1, Math.round(secs / 60));
  return `${count} ${count === 1 ? 'minute' : 'minutes'}`;
}
