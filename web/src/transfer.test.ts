// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { StoreError } from './store';
import { acceptDrops, couldntImport, exportAll, importFiles, importSummary, transferControls } from './transfer';
import type { ImportReport } from './types';

type Shown = [message: string, waiting: boolean];

function recorder(): { shown: Shown[]; show: (message: string, waiting?: boolean) => void } {
  const shown: Shown[] = [];
  return { shown, show: (message, waiting = false) => void shown.push([message, waiting]) };
}

function dragEvent(type: string, files: File[], folders: string[] = []): Event {
  const item = (file: File, isDirectory: boolean) => ({
    kind: 'file',
    getAsFile: () => file,
    webkitGetAsEntry: () => ({ isDirectory, name: file.name }),
  });
  const items = [...files.map((file) => item(file, false)), ...folders.map((name) => item(new File([], name), true))];
  return Object.assign(new Event(type, { cancelable: true }), {
    dataTransfer: {
      files: items.map((each) => each.getAsFile()),
      items,
      types: items.length > 0 ? ['Files'] : ['text/plain'],
    },
  });
}

function report(added: number, skipped: number, invalid: [string, string][] = []): ImportReport {
  return {
    added: Array.from({ length: added }, (_, i) => `${i}.pulse.json`),
    skipped,
    invalid: invalid.map(([name, reason]) => ({ name, reason })),
  };
}

describe('the import summary', () => {
  it('says what was added and what was already here, in plain counts', () => {
    // #given
    const cases = [
      { added: 12, skipped: 3, invalid: [] },
      { added: 1, skipped: 1, invalid: [] },
      { added: 0, skipped: 2, invalid: [] },
      { added: 0, skipped: 0, invalid: [] },
    ];
    // #when
    const lines = cases.map(importSummary);
    // #then
    expect(lines).toEqual([
      'Added 12 sits · 3 were already here',
      'Added 1 sit · 1 was already here',
      'Nothing new to add · 2 were already here',
      'Nothing new to add',
    ]);
  });
});

describe('importing files', () => {
  it('sends them one at a time, in order, and adds up what each did', async () => {
    // #given
    const order: string[] = [];
    let busy = false;
    const store = {
      importFile: async (file: File) => {
        expect(busy).toBe(false);
        busy = true;
        order.push(file.name);
        await new Promise((resolve) => setTimeout(resolve, 1));
        busy = false;
        return file.name === 'a.zip' ? report(2, 1, [['x.pulse.json', 'not a pulse session file']]) : report(1, 2);
      },
    };
    const { shown, show } = recorder();
    // #when
    const totals = await importFiles(store, [new File([''], 'a.zip'), new File([''], 'b.pulse.json')], show);
    // #then
    expect(order).toEqual(['a.zip', 'b.pulse.json']);
    expect(totals).toEqual({
      added: 3,
      skipped: 3,
      invalid: [{ name: 'x.pulse.json', reason: 'not a pulse session file' }],
    });
    expect(shown).toEqual([
      ['Importing 2 files…', true],
      ['Added 3 sits · 3 were already here', false],
    ]);
  });

  it('sends no folder, and lists each with what to drop instead', async () => {
    // #given
    const sent: string[] = [];
    const store = {
      importFile: async (file: File) => {
        sent.push(file.name);
        return report(1, 0);
      },
    };
    const { shown, show } = recorder();
    // #when
    const totals = await importFiles(store, [new File(['{}'], 'a.pulse.json')], show, ['pulse-sits-2026-12-17']);
    // #then
    expect(sent).toEqual(['a.pulse.json']);
    expect(totals.invalid).toEqual([
      { name: 'pulse-sits-2026-12-17', reason: 'a folder; drop the zip, or the sits inside it' },
    ]);
    expect(shown).toEqual([
      ['Importing 1 file…', true],
      ['Added 1 sit', false],
    ]);
  });

  it('says only the summary when nothing but folders was dropped', async () => {
    // #given
    const store = {
      importFile: async (): Promise<ImportReport> => {
        throw new Error('nothing should be sent');
      },
    };
    const { shown, show } = recorder();
    // #when
    const totals = await importFiles(store, [], show, ['pulse-sits-2026-12-17']);
    // #then
    expect(totals.invalid.map((problem) => problem.name)).toEqual(['pulse-sits-2026-12-17']);
    expect(shown).toEqual([['Nothing new to add', false]]);
  });

  it('stops at a failure, says why, and keeps what was done before it', async () => {
    // #given
    const store = {
      importFile: async (file: File) => {
        if (file.name === 'b.zip') throw new StoreError('closed', 'pulse open has closed. Run it again to keep looking.');
        return report(1, 0);
      },
    };
    const { shown, show } = recorder();
    // #when
    const totals = await importFiles(store, [new File([''], 'a.zip'), new File([''], 'b.zip'), new File([''], 'c.zip')], show);
    // #then
    expect(totals.added).toBe(1);
    expect(shown.at(-1)).toEqual(['pulse open has closed. Run it again to keep looking.', false]);
  });

  it('counts the sits a file added before it stopped, so their storage can be asked to last', async () => {
    // #given
    const store = {
      importFile: async (): Promise<ImportReport> => {
        throw new StoreError('failed', 'This browser has no more room for sits.', ['a.pulse.json', 'b.pulse.json']);
      },
    };
    const { show } = recorder();
    // #when
    const totals = await importFiles(store, [new File([''], 'big.zip')], show);
    // #then
    expect(totals.added).toBe(2);
  });
});

describe('exporting every sit', () => {
  it('says it is gathering them until the zip is saved under the name it was given', async () => {
    // #given
    const blob = new Blob(['PK']);
    const saved: [Blob, string][] = [];
    const { shown, show } = recorder();
    // #when
    await exportAll(
      { exportAll: async () => ({ blob, name: 'pulse-sits-2026-12-17.zip' }) },
      (b, name) => void saved.push([b, name]),
      show,
    );
    // #then
    expect(shown).toEqual([
      ['Gathering your sits…', true],
      ['Downloaded pulse-sits-2026-12-17.zip', false],
    ]);
    expect(saved).toEqual([[blob, 'pulse-sits-2026-12-17.zip']]);
  });

  it('says why when there is nothing to export', async () => {
    // #given
    const { shown, show } = recorder();
    // #when
    await exportAll(
      {
        exportAll: async () => {
          throw new StoreError('failed', 'no sits to export');
        },
      },
      () => {},
      show,
    );
    // #then
    expect(shown.at(-1)).toEqual(['no sits to export', false]);
  });
});

describe('files that could not be imported', () => {
  it('are listed with their reasons, as text', () => {
    // #given
    const invalid = [{ name: '<b>odd</b>.pulse.json', reason: 'not a pulse session file' }];
    // #when
    const list = couldntImport(invalid)!;
    // #then
    expect(list.querySelector('b')).toBeNull();
    expect(list.textContent).toBe('Couldn’t import:<b>odd</b>.pulse.json: not a pulse session file');
  });

  it('show nothing when every file could be read', () => {
    // #given
    const invalid: ImportReport['invalid'] = [];
    // #when
    const list = couldntImport(invalid);
    // #then
    expect(list).toBeNull();
  });
});

describe('the export and import controls', () => {
  it('export everything, or hand over the files picked', () => {
    // #given
    let exported = 0;
    const picked: string[][] = [];
    const controls = transferControls(
      () => void exported++,
      (files) => void picked.push(files.map((f) => f.name)),
    );
    const input = controls.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [new File([''], 'a.zip'), new File([''], 'b.pulse.json')] });
    // #when
    [...controls.querySelectorAll('button')].find((b) => b.textContent === 'export all sits')!.click();
    input.dispatchEvent(new Event('change'));
    // #then
    expect(exported).toBe(1);
    expect(picked).toEqual([['a.zip', 'b.pulse.json']]);
    expect(input.getAttribute('accept')).toBe('.zip,.json,application/zip,application/json');
    expect(input.multiple).toBe(true);
  });
});

describe('files dropped on the page', () => {
  it('are handed over, and the browser does not open them itself', () => {
    // #given
    const target = new EventTarget();
    const received: string[][] = [];
    acceptDrops(target, (files) => void received.push(files.map((file) => file.name)));
    const file = new File(['{}'], 'a.pulse.json');
    const dragged = dragEvent('dragover', [file]);
    const dropped = dragEvent('drop', [file]);
    // #when
    target.dispatchEvent(dragged);
    target.dispatchEvent(dropped);
    // #then
    expect(dragged.defaultPrevented).toBe(true);
    expect(dropped.defaultPrevented).toBe(true);
    expect(received).toEqual([['a.pulse.json']]);
  });

  it('set folders apart by name, and hand over the files beside them', () => {
    // #given
    const target = new EventTarget();
    const received: [string[], string[]][] = [];
    acceptDrops(target, (files, folders) => void received.push([files.map((file) => file.name), folders]));
    const dropped = dragEvent('drop', [new File(['{}'], 'a.pulse.json')], ['pulse-sits-2026-12-17']);
    // #when
    target.dispatchEvent(dropped);
    // #then
    expect(dropped.defaultPrevented).toBe(true);
    expect(received).toEqual([[['a.pulse.json'], ['pulse-sits-2026-12-17']]]);
  });

  it('leave a drag of anything but files to the browser', () => {
    // #given
    const target = new EventTarget();
    const received: File[][] = [];
    acceptDrops(target, (files) => void received.push(files));
    const dragged = dragEvent('dragover', []);
    const dropped = dragEvent('drop', []);
    // #when
    target.dispatchEvent(dragged);
    target.dispatchEvent(dropped);
    // #then
    expect(dragged.defaultPrevented).toBe(false);
    expect(dropped.defaultPrevented).toBe(false);
    expect(received).toEqual([]);
  });
});
