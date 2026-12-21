import { later } from './clock';
import type { Journals } from './journal';
import { type Locks, sitLock } from './locks';
import type { JournalSummary } from './types';

/** A sit cut short, as its journal tells it, or why the journal can't be read. */
export type Unfinished = { id: string; text: string; summary: JournalSummary } | { id: string; problem: string };

export interface RecoveryCore {
  readJournal(text: string): JournalSummary;
  assembleJournal(text: string, endedAt: string, note: string | null): string;
}

/** Every journal whose sit isn't in progress in some tab. */
export async function unfinishedSits(journals: Journals, locks: Locks, core: RecoveryCore): Promise<Unfinished[]> {
  const held = await locks.held();
  const found: Unfinished[] = [];
  for (const id of await journals.ids()) {
    if (held.has(sitLock(id))) continue;
    const text = await journals.text(id);
    try {
      found.push({ id, text, summary: core.readJournal(text) });
    } catch (err) {
      found.push({ id, problem: err instanceof Error ? err.message : String(err) });
    }
  }
  return found;
}

/**
 * Keeps an unfinished sit, ending at its last entry as the CLI's recovery
 * does, then lets its journal go; answers the name it was kept under, or
 * nothing when it was already kept.
 */
export async function recoverSit(
  found: { id: string; text: string; summary: JournalSummary },
  journals: Journals,
  keep: (session: string) => Promise<string | null>,
  core: RecoveryCore,
): Promise<string | null> {
  const endedAt = later(found.summary.startedAt, found.summary.lastAt);
  const name = await keep(core.assembleJournal(found.text, endedAt, null));
  await journals.remove(found.id);
  return name;
}
