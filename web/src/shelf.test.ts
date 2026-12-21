import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeCore, session } from './fake-core';
import { Shelf } from './shelf';
import { StoreError } from './store';

async function keep(shelf: Shelf, core: FakeCore, text: string): Promise<string | null> {
  const bytes = new TextEncoder().encode(text);
  return shelf.keep(core.readSit(bytes), new Blob([bytes]));
}

async function opened(): Promise<{ shelf: Shelf; core: FakeCore; factory: IDBFactory }> {
  const factory = new IDBFactory();
  const core = new FakeCore();
  return { shelf: await Shelf.open(factory, core), core, factory };
}

async function failure(promise: Promise<unknown>): Promise<StoreError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof StoreError) return err;
    throw err;
  }
  throw new Error('expected a StoreError');
}

const MORNING = '2026-12-17T06:40:00+09:00';
const EVENING = '2026-12-16T21:10:00+09:00';
const DAWN = '2026-12-15T05:30:00+09:00';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the shelf', () => {
  it('lists nothing in a new browser', async () => {
    // #given
    const { shelf } = await opened();
    // #when
    const listing = await shelf.list();
    // #then
    expect(listing).toEqual({ sits: [], problems: [] });
  });

  it('keeps sits with their summaries and lists them newest first', async () => {
    // #given
    const { shelf, core } = await opened();
    await keep(shelf, core, session('a', EVENING));
    await keep(shelf, core, session('b', MORNING));
    await keep(shelf, core, session('c', DAWN, 'metta'));
    // #when
    const listing = await shelf.list();
    // #then
    expect(listing.sits.map((sit) => [sit.file, sit.summary.practice])).toEqual([
      ['2026-12-17_0640_zazen.pulse.json', 'zazen'],
      ['2026-12-16_2110_zazen.pulse.json', 'zazen'],
      ['2026-12-15_0530_metta.pulse.json', 'metta'],
    ]);
    expect(listing.problems).toEqual([]);
  });

  it('gives a kept sit back exactly as it was given', async () => {
    // #given
    const { shelf, core } = await opened();
    const text = session('a', MORNING);
    const file = await keep(shelf, core, text);
    // #when
    const back = await shelf.get(file ?? '');
    // #then
    expect(back).toBe(text);
  });

  it('keeps a second sit with the same name under the next free name', async () => {
    // #given
    const { shelf, core } = await opened();
    // #when
    const names = [
      await keep(shelf, core, session('a', MORNING)),
      await keep(shelf, core, session('b', MORNING)),
      await keep(shelf, core, session('c', MORNING)),
    ];
    // #then
    expect(names).toEqual([
      '2026-12-17_0640_zazen.pulse.json',
      '2026-12-17_0640_zazen-2.pulse.json',
      '2026-12-17_0640_zazen-3.pulse.json',
    ]);
  });

  it('keeps a sit once, however often its id comes', async () => {
    // #given
    const { shelf, core } = await opened();
    await keep(shelf, core, session('a', MORNING));
    // #when
    const again = await keep(shelf, core, session('a', EVENING));
    // #then
    expect(again).toBeNull();
    expect((await shelf.list()).sits).toHaveLength(1);
    expect(await shelf.ids()).toEqual(new Set(['a']));
  });

  it('keeps a sit once when two tabs keep it at the same moment', async () => {
    // #given
    const { core, factory } = await opened();
    const tabs = [await Shelf.open(factory, core), await Shelf.open(factory, core)];
    // #when
    const kept = await Promise.all(tabs.map((tab) => keep(tab, core, session('a', MORNING))));
    // #then
    expect(kept.filter((name) => name !== null)).toEqual(['2026-12-17_0640_zazen.pulse.json']);
    expect((await tabs[0]?.list())?.sits).toHaveLength(1);
  });

  it('keeps nothing of a sit that won’t fit', async () => {
    // #given
    const { shelf, core } = await opened();
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    // #when
    const kept = keep(shelf, core, session('a', MORNING));
    // #then
    await expect(kept).rejects.toThrow(expect.objectContaining({ name: 'QuotaExceededError' }));
    vi.restoreAllMocks();
    expect(await shelf.list()).toEqual({ sits: [], problems: [] });
  });

  it('says a sit that isn’t here is missing', async () => {
    // #given
    const { shelf } = await opened();
    // #when
    const err = await failure(shelf.get('2026-12-17_0640_zazen.pulse.json'));
    // #then
    expect([err.kind, err.message]).toEqual(['missing', 'That sit isn’t here anymore.']);
  });

  it('rebuilds summaries made by another analysis version, once', async () => {
    // #given
    const { shelf, core } = await opened();
    await keep(shelf, core, session('a', MORNING));
    await keep(shelf, core, session('b', EVENING));
    core.version = 2;
    core.reads = 0;
    // #when
    const first = await shelf.list();
    const second = await shelf.list();
    // #then
    expect(core.reads).toBe(2);
    expect(first.sits.map((sit) => sit.summary.analysisVersion)).toEqual([2, 2]);
    expect(second).toEqual(first);
  });

  it('lists a sit that can no longer be read as a problem, and keeps it', async () => {
    // #given
    const { shelf, core } = await opened();
    const file = await keep(shelf, core, session('a', MORNING));
    core.version = 2;
    core.unreadable.add('a');
    // #when
    const listing = await shelf.list();
    // #then
    expect(listing).toEqual({ sits: [], problems: [`${file}: not a pulse session file`] });
    expect(await shelf.get(file ?? '')).toBe(session('a', MORNING));
  });

  it('moves a sit to the trash and back, under names free on each side', async () => {
    // #given
    const { shelf, core } = await opened();
    const file = (await keep(shelf, core, session('a', MORNING))) ?? '';
    // #when
    const trashed = await shelf.trash(file);
    const emptied = await shelf.list();
    await keep(shelf, core, session('b', MORNING));
    const restored = await shelf.restore(trashed);
    // #then
    expect([trashed, emptied.sits.length, restored]).toEqual([
      '2026-12-17_0640_zazen.pulse.json',
      0,
      '2026-12-17_0640_zazen-2.pulse.json',
    ]);
    expect((await shelf.list()).sits.map((sit) => sit.file)).toEqual([
      '2026-12-17_0640_zazen.pulse.json',
      '2026-12-17_0640_zazen-2.pulse.json',
    ]);
    expect(await shelf.get(restored)).toBe(session('a', MORNING));
  });

  it('gives two trashed sits of the same name names of their own in the trash', async () => {
    // #given
    const { shelf, core } = await opened();
    const first = (await keep(shelf, core, session('a', MORNING))) ?? '';
    const second = (await keep(shelf, core, session('b', MORNING))) ?? '';
    // #when
    const names = [await shelf.trash(first), await shelf.trash(second)];
    // #then
    expect(names).toEqual(['2026-12-17_0640_zazen.pulse.json', '2026-12-17_0640_zazen-2.pulse.json']);
  });

  it('doesn’t count a sit in the trash as kept', async () => {
    // #given
    const { shelf, core } = await opened();
    await shelf.trash((await keep(shelf, core, session('a', MORNING))) ?? '');
    // #when
    const ids = await shelf.ids();
    const again = await keep(shelf, core, session('a', MORNING));
    // #then
    expect([ids.size, again]).toEqual([0, '2026-12-17_0640_zazen.pulse.json']);
  });

  it('won’t restore a sit that has been kept again since, and leaves it in the trash', async () => {
    // #given
    const { shelf, core } = await opened();
    const trashed = await shelf.trash((await keep(shelf, core, session('a', MORNING))) ?? '');
    await keep(shelf, core, session('a', MORNING));
    // #when
    const first = await failure(shelf.restore(trashed));
    const second = await failure(shelf.restore(trashed));
    // #then
    expect([first.kind, first.message]).toEqual(['failed', 'That sit is already here.']);
    expect(second.message).toBe('That sit is already here.');
    expect((await shelf.list()).sits).toHaveLength(1);
  });

  it('says a sit to trash or restore that isn’t there is missing', async () => {
    // #given
    const { shelf } = await opened();
    // #when
    const errors = [await failure(shelf.trash('gone.pulse.json')), await failure(shelf.restore('gone.pulse.json'))];
    // #then
    expect(errors.map((err) => err.kind)).toEqual(['missing', 'missing']);
  });

  it('gives every kept sit in file-name order', async () => {
    // #given
    const { shelf, core } = await opened();
    await keep(shelf, core, session('b', MORNING));
    await keep(shelf, core, session('c', DAWN));
    await keep(shelf, core, session('a', EVENING));
    // #when
    const every = await shelf.every();
    // #then
    expect(every.map((sit) => [sit.file, sit.id])).toEqual([
      ['2026-12-15_0530_zazen.pulse.json', 'c'],
      ['2026-12-16_2110_zazen.pulse.json', 'a'],
      ['2026-12-17_0640_zazen.pulse.json', 'b'],
    ]);
  });
});
