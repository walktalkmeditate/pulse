import { el } from './dom';

const NOTE_KEY = 'pulse-keep-note';
const DISMISSED = 'dismissed';

type Keeper = Pick<StorageManager, 'persisted' | 'persist'>;
type Prefs = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * Whether the note that this browser may clear its sits is needed: when its
 * storage isn't kept for good and the note hasn't been dismissed. With `ask`,
 * as after sits are added, the browser is first asked to keep it for good.
 */
export async function needsKeepNote(storage: Keeper | undefined, prefs: Prefs, ask: boolean): Promise<boolean> {
  let kept: boolean;
  try {
    kept = storage !== undefined && ((await storage.persisted()) || (ask && (await storage.persist())));
  } catch {
    kept = false;
  }
  return !kept && prefs.getItem(NOTE_KEY) !== DISMISSED;
}

export function dismissKeepNote(prefs: Prefs): void {
  prefs.setItem(NOTE_KEY, DISMISSED);
}

/** "This browser may clear your sits…", whose "Export them" starts the export. */
export function keepNote(onExport: () => void, onDismiss: () => void): HTMLElement {
  const exportButton = el('button', { class: 'link', type: 'button' }, 'Export them');
  exportButton.addEventListener('click', onExport);
  const dismiss = el('button', { class: 'link', type: 'button' }, 'Got it');
  dismiss.addEventListener('click', onDismiss);
  return el(
    'aside',
    { class: 'keep-note' },
    'This browser may clear your sits when it runs short of space. ',
    exportButton,
    ' now and then to keep a copy. ',
    dismiss,
  );
}
