import { el } from './dom';

const SOURCE = 'https://github.com/walktalkmeditate/pilgrim-pulse';

/** "pulse is not a medical device · source", at the foot of every page. */
export function colophon(): HTMLElement {
  return el('p', { class: 'colophon' }, 'pulse is not a medical device · ', el('a', { href: SOURCE }, 'source'));
}
