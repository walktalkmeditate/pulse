import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeCore, session } from './fake-core';
import cliExportUrl from './fixtures/cli-export.zip?inline';
import finderUrl from './fixtures/finder.zip?inline';
import { importInto } from './importing';
import { Shelf } from './shelf';
import { StoreError } from './store';
import { entryBytes, writeZip, zipEntries } from './zip';

const SITS = [
  '2026-12-15_0530_metta.pulse.json',
  '2026-12-16_2110_breath.pulse.json',
  '2026-12-17_0640_zazen.pulse.json',
];
const MORNING = '2026-12-17T06:40:00+09:00';
const EVENING = '2026-12-16T21:10:00+09:00';
const DAWN = '2026-12-15T05:30:00+09:00';

async function opened(): Promise<{ shelf: Shelf; core: FakeCore; factory: IDBFactory }> {
  const factory = new IDBFactory();
  const core = new FakeCore();
  return { shelf: await Shelf.open(factory, core), core, factory };
}

async function fixture(url: string, name: string): Promise<File> {
  return new File([await (await fetch(url)).blob()], name);
}

async function zipFile(name: string, entries: [string, string][]): Promise<File> {
  return new File([await writeZip(entries.map(([entry, text]) => ({ name: entry, data: new Blob([text]) })))], name);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('importing into the browser', () => {
  it('adds the sits of a zip made by pulse export, byte for byte', async () => {
    // #given
    const { shelf, core } = await opened();
    const zip = await fixture(cliExportUrl, 'pulse-sits-2026-12-17.zip');
    // #when
    const report = await importInto(shelf, core, zip);
    // #then
    expect(report).toEqual({ added: SITS, skipped: 0, invalid: [] });
    for (const entry of await zipEntries(zip)) {
      const bytes = (await entryBytes(zip, entry, Number.MAX_SAFE_INTEGER)) ?? new Uint8Array();
      expect(await shelf.get(entry.name.replace('sits/', ''))).toBe(new TextDecoder().decode(bytes));
    }
  });

  it('adds the sits of a zip Finder made, and says nothing of what macOS added', async () => {
    // #given
    const { shelf, core } = await opened();
    // #when
    const report = await importInto(shelf, core, await fixture(finderUrl, 'sits.zip'));
    // #then
    expect([[...report.added].sort(), report.skipped, report.invalid]).toEqual([SITS, 0, []]);
  });

  it('tells a zip from a session file by what it holds, not what it’s called', async () => {
    // #given
    const { shelf, core } = await opened();
    const sessionNamedZip = new File([session('a', MORNING)], 'notes.zip');
    const zipNamedJson = await zipFile('sits.pulse.json', [['sits/b.pulse.json', session('b', EVENING)]]);
    // #when
    const reports = [await importInto(shelf, core, sessionNamedZip), await importInto(shelf, core, zipNamedJson)];
    // #then
    expect(reports.map((report) => report.added)).toEqual([
      ['2026-12-17_0640_zazen.pulse.json'],
      ['2026-12-16_2110_zazen.pulse.json'],
    ]);
  });

  it('never lets a name inside a zip choose what a sit is called', async () => {
    // #given
    const { shelf, core } = await opened();
    const zip = await zipFile('hostile.zip', [
      ['../../evil.pulse.json', session('a', MORNING)],
      ['/abs/x.pulse.json', session('b', EVENING)],
      ['deep/down/far/y.pulse.json', session('c', DAWN, 'metta')],
      ['__MACOSX/sits/._y.pulse.json', 'resource fork'],
      ['__MACOSX/sits/w.pulse.json', session('d', '2026-12-14T07:15:00+09:00')],
      ['sits/._z.pulse.json', 'resource fork'],
      ['sits/', ''],
      ['notes.txt', 'not a sit'],
    ]);
    // #when
    const report = await importInto(shelf, core, zip);
    // #then
    expect(report).toEqual({
      added: ['2026-12-17_0640_zazen.pulse.json', '2026-12-16_2110_zazen.pulse.json', '2026-12-15_0530_metta.pulse.json'],
      skipped: 0,
      invalid: [],
    });
    expect((await shelf.list()).sits.map((sit) => sit.file).sort()).toEqual([
      '2026-12-15_0530_metta.pulse.json',
      '2026-12-16_2110_zazen.pulse.json',
      '2026-12-17_0640_zazen.pulse.json',
    ]);
  });

  it('counts sits already here and adds nothing twice', async () => {
    // #given
    const { shelf, core } = await opened();
    await importInto(shelf, core, await fixture(cliExportUrl, 'a.zip'));
    // #when
    const again = await importInto(shelf, core, await fixture(cliExportUrl, 'a.zip'));
    // #then
    expect(again).toEqual({ added: [], skipped: 3, invalid: [] });
    expect((await shelf.list()).sits).toHaveLength(3);
  });

  it('adds a sit that appears twice in one zip once', async () => {
    // #given
    const { shelf, core } = await opened();
    const zip = await zipFile('twice.zip', [
      ['one/a.pulse.json', session('a', MORNING)],
      ['two/a.pulse.json', session('a', MORNING)],
    ]);
    // #when
    const report = await importInto(shelf, core, zip);
    // #then
    expect(report).toEqual({ added: ['2026-12-17_0640_zazen.pulse.json'], skipped: 1, invalid: [] });
  });

  it('lists what it can’t read with the reason, and adds the rest', async () => {
    // #given
    const { shelf, core } = await opened();
    const zip = await zipFile('mixed.zip', [
      ['sits/newer.pulse.json', session('n', MORNING, 'zazen', { version: 99 })],
      ['sits/hello.pulse.json', '{"hello": 1}'],
      ['sits/broken.pulse.json', '{"id": '],
      ['sits/good.pulse.json', session('g', EVENING)],
    ]);
    // #when
    const report = await importInto(shelf, core, zip);
    // #then
    expect(report).toEqual({
      added: ['2026-12-16_2110_zazen.pulse.json'],
      skipped: 0,
      invalid: [
        { name: 'sits/newer.pulse.json', reason: 'made by a newer pulse; update to open it' },
        { name: 'sits/hello.pulse.json', reason: 'not a pulse session file' },
        { name: 'sits/broken.pulse.json', reason: 'couldn’t read the session' },
      ],
    });
  });

  it('lists a zip it can’t open and adds nothing from it', async () => {
    // #given
    const { shelf, core } = await opened();
    const whole = await zipFile('whole.zip', [['sits/a.pulse.json', session('a', MORNING)]]);
    const cut = new File([whole.slice(0, whole.size - 30)], 'broken.zip');
    // #when
    const report = await importInto(shelf, core, cut);
    // #then
    expect(report).toEqual({
      added: [],
      skipped: 0,
      invalid: [{ name: 'broken.zip', reason: 'not a zip pulse can open (its directory is missing; it may be cut short)' }],
    });
  });

  it('refuses a sit larger than a sit can be, in a zip or by itself, without reading it', async () => {
    // #given
    const { shelf, core } = await opened();
    const big = session('a', MORNING, 'zazen', { padding: 'x'.repeat(2000) });
    const zip = await zipFile('big.zip', [['sits/big.pulse.json', big]]);
    const loose = new File(['not even json, '.repeat(200)], 'big.pulse.json');
    // #when
    const reports = [await importInto(shelf, core, zip, 1000), await importInto(shelf, core, loose, 1000)];
    // #then
    expect(reports.map((report) => report.invalid)).toEqual([
      [{ name: 'sits/big.pulse.json', reason: 'too large to be a sit' }],
      [{ name: 'big.pulse.json', reason: 'too large to be a sit' }],
    ]);
    expect(core.reads).toBe(0);
  });

  it('adds a sit back that was in the trash', async () => {
    // #given
    const { shelf, core } = await opened();
    const file = new File([session('a', MORNING)], 'a.pulse.json');
    const [name] = (await importInto(shelf, core, file)).added;
    await shelf.trash(name ?? '');
    // #when
    const again = await importInto(shelf, core, file);
    // #then
    expect(again.added).toEqual(['2026-12-17_0640_zazen.pulse.json']);
  });

  it('keeps what was added when the browser runs out of room, and says so', async () => {
    // #given
    const { shelf, core } = await opened();
    const keep = shelf.keep.bind(shelf);
    let kept = 0;
    vi.spyOn(shelf, 'keep').mockImplementation(async (read, bytes) => {
      kept += 1;
      if (kept === 2) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      return keep(read, bytes);
    });
    // #when
    const err = await importInto(shelf, core, await fixture(cliExportUrl, 'a.zip')).catch((e: unknown) => e);
    // #then
    expect(err).toBeInstanceOf(StoreError);
    expect((err as StoreError).message).toBe(
      'This browser has no more room for sits. The import stopped after adding 1 sit (2026-12-15_0530_metta.pulse.json).',
    );
    expect((err as StoreError).added).toEqual(['2026-12-15_0530_metta.pulse.json']);
    expect((await shelf.list()).sits.map((sit) => sit.file)).toEqual(['2026-12-15_0530_metta.pulse.json']);
  });

  it('says why when keeping a sit fails for another reason', async () => {
    // #given
    const { shelf, core } = await opened();
    vi.spyOn(shelf, 'keep').mockRejectedValue(new DOMException('The database connection is closing.', 'InvalidStateError'));
    // #when
    const err = await importInto(shelf, core, new File([session('a', MORNING)], 'a.pulse.json')).catch((e: unknown) => e);
    // #then
    expect((err as StoreError).message).toBe(
      'The import stopped before adding any sits: The database connection is closing.',
    );
  });

  it('adds each sit once when two tabs import the same zip at once', async () => {
    // #given
    const { core, factory } = await opened();
    const tabs = [await Shelf.open(factory, core), await Shelf.open(factory, core)];
    const zip = await fixture(cliExportUrl, 'a.zip');
    // #when
    const reports = await Promise.all(tabs.map((tab) => importInto(tab, core, zip)));
    // #then
    expect(reports.flatMap((report) => report.added).sort()).toEqual(SITS);
    expect(reports.reduce((sum, report) => sum + report.skipped, 0)).toBe(3);
  });
});
