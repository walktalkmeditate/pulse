import { el } from './dom';
import type { SessionStore } from './store';
import type { ImportReport } from './types';

const ACCEPT = '.zip,.json,application/zip,application/json';

/** Shows a message; a waiting one stays until the next message replaces it. */
export type Show = (message: string, waiting?: boolean) => void;

export interface ImportTotals {
  added: number;
  skipped: number;
  invalid: ImportReport['invalid'];
}

/** "Added 12 sits · 3 were already here", or "Nothing new to add". */
export function importSummary(totals: ImportTotals): string {
  const added =
    totals.added === 0 ? 'Nothing new to add' : `Added ${totals.added} ${totals.added === 1 ? 'sit' : 'sits'}`;
  if (totals.skipped === 0) return added;
  return `${added} · ${totals.skipped} ${totals.skipped === 1 ? 'was' : 'were'} already here`;
}

/**
 * Sends the files one at a time, in the order given, so a sit in two of them
 * is skipped the second time; adds up what each did. A failure stops the rest
 * and is said plainly; what was done before it stays.
 */
export async function importFiles(
  store: Pick<SessionStore, 'importFile'>,
  files: File[],
  show: Show,
): Promise<ImportTotals> {
  const totals: ImportTotals = { added: 0, skipped: 0, invalid: [] };
  show(`Importing ${files.length} ${files.length === 1 ? 'file' : 'files'}…`, true);
  for (const file of files) {
    try {
      const report = await store.importFile(file);
      totals.added += report.added.length;
      totals.skipped += report.skipped;
      totals.invalid.push(...report.invalid);
    } catch (err) {
      show(err instanceof Error ? err.message : String(err));
      return totals;
    }
  }
  show(importSummary(totals));
  return totals;
}

/** Downloads every sit as one zip, under the name pulse open gives it. */
export async function exportAll(
  store: Pick<SessionStore, 'exportAll'>,
  save: (blob: Blob, name: string) => void,
  show: Show,
): Promise<void> {
  show('Gathering your sits…', true);
  try {
    const { blob, name } = await store.exportAll();
    save(blob, name);
    show(`Downloaded ${name}`);
  } catch (err) {
    show(err instanceof Error ? err.message : String(err));
  }
}

/** "Couldn’t import:" and each file's name and reason, always as text. */
export function couldntImport(invalid: ImportReport['invalid']): HTMLElement | null {
  if (invalid.length === 0) return null;
  const list = el('ul', { class: 'problems' });
  for (const { name, reason } of invalid) list.append(el('li', {}, `${name}: ${reason}`));
  return el('section', { class: 'import-problems' }, el('p', { class: 'problems-title' }, 'Couldn’t import:'), list);
}

/** Files dropped on `target` go to `onFiles` instead of being opened by the browser. */
export function acceptDrops(target: EventTarget, onFiles: (files: File[]) => void): void {
  target.addEventListener('dragover', (event) => {
    if ((event as DragEvent).dataTransfer?.types.includes('Files')) event.preventDefault();
  });
  target.addEventListener('drop', (event) => {
    const files = [...((event as DragEvent).dataTransfer?.files ?? [])];
    if (files.length === 0) return;
    event.preventDefault();
    onFiles(files);
  });
}

/** "export all sits · import sits", the second opening a picker for zips and session files. */
export function transferControls(onExport: () => void, onImport: (files: File[]) => void): HTMLElement {
  const exportButton = el('button', { class: 'link', type: 'button' }, 'export all sits');
  exportButton.addEventListener('click', onExport);
  const picker = el('input', { type: 'file', accept: ACCEPT, hidden: '' });
  picker.multiple = true;
  picker.addEventListener('change', () => {
    const files = [...(picker.files ?? [])];
    picker.value = '';
    if (files.length > 0) onImport(files);
  });
  const importButton = el('button', { class: 'link', type: 'button' }, 'import sits');
  importButton.addEventListener('click', () => picker.click());
  return el('p', { class: 'transfer' }, exportButton, ' · ', importButton, picker);
}
