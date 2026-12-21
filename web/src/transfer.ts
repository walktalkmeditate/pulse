import { el } from './dom';
import { type SessionStore, StoreError } from './store';
import type { ImportReport } from './types';

const ACCEPT = '.zip,.json,application/zip,application/json';
const FOLDER = 'a folder; drop the zip, or the sits inside it';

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
 * and is said plainly; what was done before it stays. Folders can't be sent:
 * each is listed with what to drop instead.
 */
export async function importFiles(
  store: Pick<SessionStore, 'importFile'>,
  files: File[],
  show: Show,
  folders: string[] = [],
): Promise<ImportTotals> {
  const totals: ImportTotals = { added: 0, skipped: 0, invalid: folders.map((name) => ({ name, reason: FOLDER })) };
  if (files.length > 0) show(`Importing ${files.length} ${files.length === 1 ? 'file' : 'files'}…`, true);
  for (const file of files) {
    try {
      const report = await store.importFile(file);
      totals.added += report.added.length;
      totals.skipped += report.skipped;
      totals.invalid.push(...report.invalid);
    } catch (err) {
      if (err instanceof StoreError) totals.added += err.added.length;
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

/**
 * Files dropped on `target` go to `onDrop` instead of being opened by the
 * browser, with the folders among them named apart.
 */
export function acceptDrops(target: EventTarget, onDrop: (files: File[], folders: string[]) => void): void {
  target.addEventListener('dragover', (event) => {
    if ((event as DragEvent).dataTransfer?.types.includes('Files')) event.preventDefault();
  });
  target.addEventListener('drop', (event) => {
    const transfer = (event as DragEvent).dataTransfer;
    if (!transfer || transfer.files.length === 0) return;
    event.preventDefault();
    const files: File[] = [];
    const folders: string[] = [];
    for (const item of transfer.items) {
      const entry = item.webkitGetAsEntry();
      const file = item.getAsFile();
      if (entry?.isDirectory) folders.push(entry.name);
      else if (file) files.push(file);
    }
    onDrop(files, folders);
  });
}

/** "export all sits · import sits", the second opening a picker for zips and session files. */
export function transferControls(onExport: () => void, onImport: (files: File[]) => void): HTMLElement {
  const exportButton = el('button', { class: 'link', type: 'button' }, 'export all sits');
  exportButton.addEventListener('click', onExport);
  return el('p', { class: 'transfer' }, exportButton, ' · ', ...importButton('import sits', 'link', onImport));
}

/** A button that opens a picker for zips and session files, several at once, and the picker. */
export function importButton(label: string, className: string, onImport: (files: File[]) => void): HTMLElement[] {
  const picker = el('input', { type: 'file', accept: ACCEPT, hidden: '' });
  picker.multiple = true;
  picker.addEventListener('change', () => {
    const files = [...(picker.files ?? [])];
    picker.value = '';
    if (files.length > 0) onImport(files);
  });
  const button = el('button', { class: className, type: 'button' }, label);
  button.addEventListener('click', () => picker.click());
  return [button, picker];
}
