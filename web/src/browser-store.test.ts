import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { BrowserStore, exportName } from './browser-store';
import { FakeCore, session } from './fake-core';
import cliExportUrl from './fixtures/cli-export.zip?inline';
import { FolderStore, StoreError } from './store';
import { entryBytes, zipEntries } from './zip';

const SOLSTICE = new Date(2026, 11, 21, 7, 30);

async function opened(): Promise<BrowserStore> {
  return BrowserStore.open(new IDBFactory(), new FakeCore(), () => SOLSTICE);
}

async function contents(zip: Blob): Promise<[string, string][]> {
  const read: [string, string][] = [];
  for (const entry of await zipEntries(zip)) {
    const bytes = (await entryBytes(zip, entry, Number.MAX_SAFE_INTEGER)) ?? new Uint8Array();
    read.push([entry.name, new TextDecoder().decode(bytes)]);
  }
  return read;
}

describe('the browser store', () => {
  it('is the browser’s; pulse open’s is the folder’s', async () => {
    // #given
    const stores = [await opened(), new FolderStore('key')];
    // #when
    const kinds = stores.map((store) => store.kind);
    // #then
    expect(kinds).toEqual(['browser', 'folder']);
  });

  it('lists what it imports', async () => {
    // #given
    const store = await opened();
    await store.importFile(new File([session('a', '2026-12-17T06:40:00+09:00')], 'a.pulse.json'));
    // #when
    const listing = await store.list();
    // #then
    expect(listing.sits.map((sit) => sit.file)).toEqual(['2026-12-17_0640_zazen.pulse.json']);
  });

  it('exports every sit as pulse export does: sits/<name>, in name order, named for today', async () => {
    // #given
    const store = await opened();
    const sits = [session('b', '2026-12-17T06:40:00+09:00'), session('a', '2026-12-15T05:30:00+09:00', 'metta')];
    for (const [i, text] of sits.entries()) await store.importFile(new File([text], `${i}.pulse.json`));
    // #when
    const { blob, name } = await store.exportAll();
    // #then
    expect(name).toBe('pulse-sits-2026-12-21.zip');
    expect(await contents(blob)).toEqual([
      ['sits/2026-12-15_0530_metta.pulse.json', sits[1]],
      ['sits/2026-12-17_0640_zazen.pulse.json', sits[0]],
    ]);
  });

  it('exports the same sits, byte for byte, as the pulse export zip it imported', async () => {
    // #given
    const store = await opened();
    const zip = new File([await (await fetch(cliExportUrl)).blob()], 'pulse-sits.zip');
    await store.importFile(zip);
    // #when
    const { blob } = await store.exportAll();
    // #then
    expect(await contents(blob)).toEqual(await contents(zip));
  });

  it('leaves the trash out of an export', async () => {
    // #given
    const store = await opened();
    await store.importFile(new File([session('a', '2026-12-17T06:40:00+09:00')], 'a.pulse.json'));
    await store.importFile(new File([session('b', '2026-12-16T21:10:00+09:00')], 'b.pulse.json'));
    await store.trash('2026-12-17_0640_zazen.pulse.json');
    // #when
    const { blob } = await store.exportAll();
    // #then
    expect((await contents(blob)).map(([entry]) => entry)).toEqual(['sits/2026-12-16_2110_zazen.pulse.json']);
  });

  it('says there are no sits to export', async () => {
    // #given
    const store = await opened();
    // #when
    const err = await store.exportAll().catch((e: unknown) => e);
    // #then
    expect(err).toBeInstanceOf(StoreError);
    expect((err as StoreError).message).toBe('no sits to export');
  });
});

describe('the name of an export', () => {
  it('is the local date, as pulse export names it', () => {
    // #given
    const lateEvening = new Date(2026, 0, 5, 23, 59);
    // #when
    const name = exportName(lateEvening);
    // #then
    expect(name).toBe('pulse-sits-2026-01-05.zip');
  });
});
