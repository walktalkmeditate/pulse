import { colophon } from './colophon';
import { el, picture } from './dom';
import { markSvg, VERMILION } from './mark';
import type { Hemisphere } from './season';
import { otherTheme, type Theme } from './theme';

const BELL_KEY = 'pulse-page-bell';
const DAY_OR_NIGHT: Record<Theme, string> = { light: 'day', dark: 'night' };

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

export interface HeaderDeps {
  theme: Theme;
  changeTheme(): void;
  /** The bell of a page that rings one; null where nothing rings. */
  bell: { on: boolean; turn(on: boolean): void } | null;
}

export function pageHeader({ theme, changeTheme, bell }: HeaderDeps): HTMLElement {
  const mark = picture(markSvg(VERMILION[theme], ' aria-hidden="true"'), 'mark');
  const change = el('button', { class: 'theme', type: 'button', 'aria-label': `Change to ${DAY_OR_NIGHT[otherTheme(theme)]}` }, el('span', {}));
  change.addEventListener('click', changeTheme);
  return el(
    'header',
    { class: 'top' },
    el('a', { class: 'word', href: '#/' }, mark, 'pulse'),
    el('div', { class: 'tools' }, bell && bellButton(bell), change),
  );
}

function bellButton(bell: NonNullable<HeaderDeps['bell']>): HTMLButtonElement {
  let on = bell.on;
  const button = el('button', { class: 'bell', type: 'button' });
  const say = () => {
    button.textContent = `Turn the bell ${on ? 'off' : 'on'}`;
  };
  button.addEventListener('click', () => {
    on = !on;
    say();
    bell.turn(on);
  });
  say();
  return button;
}

export interface FooterDeps {
  hemisphere: Hemisphere;
  changeHemisphere(): void;
}

export function pageFooter({ hemisphere, changeHemisphere }: FooterDeps): HTMLElement {
  const other = hemisphere === 'north' ? 'south' : 'north';
  const change = el('button', { class: 'link', type: 'button' }, `use the ${other}ern seasons`);
  change.addEventListener('click', changeHemisphere);
  return el(
    'footer',
    {},
    el('p', {}, `Seasons follow the ${hemisphere}ern hemisphere · `, change),
    el('p', { class: 'siblings' }, el('a', { href: 'https://pilgrimapp.org/' }, 'Pilgrim'), ' ', el('a', { href: 'https://podcast.pilgrimapp.org/' }, 'Pilgrim on the Path')),
    colophon(),
  );
}

/**
 * Remembers which control of the header or the footer has the focus. The
 * function it returns gives it to the same control of the page built since.
 */
export function holdControl(app: ParentNode): () => void {
  const held = document.activeElement;
  const region = ['.top', 'footer'].find((name) => app.querySelector(name)?.contains(held));
  if (!region || !held?.className) return () => {};
  return () => app.querySelector<HTMLElement>(`${region} .${held.className}`)?.focus({ preventScroll: true });
}

/** Whether the page's own bells ring; off until someone asks for them. `storage` may throw where a browser blocks it. */
export function readPageBell(storage: () => Storage): boolean {
  try {
    return storage().getItem(BELL_KEY) === 'on';
  } catch {
    return false;
  }
}

export function savePageBell(storage: () => Storage, on: boolean): void {
  try {
    storage().setItem(BELL_KEY, on ? 'on' : 'off');
  } catch {
    // A browser that won't keep it asks again next time.
  }
}
