import { el } from './dom';
import type { Unfinished } from './recovery';
import { dayName } from './sit';
import type { JournalSummary } from './types';
import { clockTime } from './wall';

type Found = Extract<Unfinished, { summary: JournalSummary }>;

export interface RecoveryActions {
  recover(found: Found): void;
  discard(id: string): void;
}

/** A note above the wall for each sit cut short: Recover it or Discard; nothing when there are none. */
export function recoveryNotes(unfinished: Unfinished[], actions: RecoveryActions): HTMLElement | null {
  if (unfinished.length === 0) return null;
  return el(
    'section',
    { class: 'recovery' },
    ...unfinished.map((found) => {
      const discard = button('Discard', () => actions.discard(found.id));
      if (!('summary' in found)) {
        return el('p', {}, `An unfinished sit couldn’t be read (${found.problem}). `, discard);
      }
      const { practice, startedAt } = found.summary;
      return el(
        'p',
        {},
        `An unfinished ${practice} sit from ${dayName(startedAt)}, ${clockTime(startedAt)}. `,
        button('Recover it', () => actions.recover(found)),
        ' · ',
        discard,
      );
    }),
  );
}

/** "Recovered the zazen sit from 6:40 am." */
export function recoveredText(summary: JournalSummary): string {
  return `Recovered the ${summary.practice} sit from ${clockTime(summary.startedAt)}.`;
}

function button(label: string, run: () => void): HTMLButtonElement {
  const node = el('button', { class: 'link', type: 'button' }, label);
  node.addEventListener('click', run);
  return node;
}
