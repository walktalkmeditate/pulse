import { IDBFactory, IDBIndex } from 'fake-indexeddb';
import { beforeAll, describe, expect, it } from 'vitest';
import { BrowserStore } from './browser-store';
import { Journals } from './journal';
import { type Locks, sitLock } from './locks';
import { journalLines, playSimulatedSit } from './played-sit';
import { loadRealCore } from './real-core';
import { recoverSit, unfinishedSits } from './recovery';
import { journalsWithRoom } from './roomy-journals';
import { analysisVersion, assembleJournal, readJournal, readSit } from './wasm';

const CORE = { readSit, analysisVersion };
const RECOVERY = { readJournal, assembleJournal };

/** Locks as one browser keeps them, with names already held by other tabs. */
function locks(...heldElsewhere: string[]): Locks {
  const held = new Set(heldElsewhere);
  return {
    hold: async (name) => {
      held.add(name);
      return () => held.delete(name);
    },
    held: async () => new Set(held),
  };
}

async function opened(): Promise<{ journals: Journals; store: BrowserStore }> {
  const factory = new IDBFactory();
  return { journals: await Journals.open(factory), store: await BrowserStore.open(factory, CORE) };
}

/** A simulated sit's journal, kept as a sit in progress keeps it, in chunks. */
async function journaled(journals: Journals, lines: string[], id = 'played-sit'): Promise<void> {
  const writer = journals.writer(id);
  for (const [i, line] of lines.entries()) {
    writer.add(line);
    if (i % 200 === 199) await writer.flush();
  }
  await writer.flush();
}

beforeAll(loadRealCore);

describe('a sit’s journal', () => {
  it('keeps the lines added since the last flush as one chunk, and gives them all back in order', async () => {
    // #given
    const { journals } = await opened();
    const writer = journals.writer('sit-a');
    // #when
    writer.add('{"header":1}');
    writer.add('{"entry":1}');
    await writer.flush();
    await writer.flush();
    writer.add('{"entry":2}');
    await writer.flush();
    // #then
    expect(await journals.text('sit-a')).toBe('{"header":1}\n{"entry":1}\n{"entry":2}');
  });

  it('keeps the lines a full browser refused with the next flush, in order, once there is room', async () => {
    // #given
    const room = { left: 0 };
    const journals = await journalsWithRoom(new IDBFactory(), room);
    const writer = journals.writer('played-sit');
    writer.add('header');
    const refused = await writer.flush().then(
      () => 'kept',
      (err: DOMException) => err.name,
    );
    // #when
    room.left = 10;
    writer.add('heartbeat');
    await writer.flush();
    // #then
    expect([refused, await journals.text('played-sit'), writer.complete]).toEqual(['QuotaExceededError', 'header\nheartbeat', true]);
  });

  it('lists each journal once, and removes only the one asked for', async () => {
    // #given
    const { journals } = await opened();
    for (const id of ['sit-a', 'sit-b']) {
      const writer = journals.writer(id);
      writer.add(`{"id":"${id}"}`);
      await writer.flush();
      writer.add('{"more":true}');
      await writer.flush();
    }
    // #when
    await journals.remove('sit-a');
    // #then
    expect([await journals.ids(), await journals.text('sit-a')]).toEqual([['sit-b'], '']);
  });

  it('lists none, rather than failing, in Safari, which can’t open a unique cursor on an empty index', async () => {
    // #given
    const { journals } = await opened();
    const openKeyCursor = IDBIndex.prototype.openKeyCursor;
    // Safari fails such a request with "UnknownError: Unable to open cursor"; refusing outright stands in for it.
    IDBIndex.prototype.openKeyCursor = function (this: IDBIndex, ...args: Parameters<typeof openKeyCursor>) {
      if (args[1]?.endsWith('unique')) throw new DOMException('Unable to open cursor', 'UnknownError');
      return openKeyCursor.apply(this, args);
    };
    // #when
    let ids: string[];
    try {
      ids = await journals.ids();
    } finally {
      IDBIndex.prototype.openKeyCursor = openKeyCursor;
    }
    // #then
    expect(ids).toEqual([]);
  });
});

describe('unfinished sits', () => {
  it('are found in journals whose sit isn’t in progress in another tab', async () => {
    // #given
    const { journals } = await opened();
    const lines = journalLines(playSimulatedSit());
    await journaled(journals, lines, 'played-sit');
    await journaled(journals, lines.map((line) => line.replace('played-sit', 'other-sit')), 'other-sit');
    // #when
    const found = await unfinishedSits(journals, locks(sitLock('other-sit')), RECOVERY);
    // #then
    expect(found.map((sit) => ('summary' in sit ? [sit.id, sit.summary.practice, sit.summary.lastAt > 50] : sit))).toEqual([
      ['played-sit', 'zazen', true],
    ]);
  });

  it('include a journal that can’t be read, saying why', async () => {
    // #given
    const { journals } = await opened();
    const writer = journals.writer('broken');
    writer.add('not a journal');
    await writer.flush();
    // #when
    const found = await unfinishedSits(journals, locks(), RECOVERY);
    // #then
    expect(found).toEqual([{ id: 'broken', problem: expect.stringContaining('journal') }]);
  });

  it('are recovered onto the shelf, ending at their last entry, and their journal goes', async () => {
    // #given
    const { journals, store } = await opened();
    await journaled(journals, journalLines(playSimulatedSit()));
    const [found] = await unfinishedSits(journals, locks(), RECOVERY);
    if (!found || !('summary' in found)) throw new Error('expected an unfinished sit');
    // #when
    const name = await recoverSit(found, journals, (session) => store.keepSit(session), RECOVERY);
    // #then
    const kept = JSON.parse(await store.get(name ?? ''));
    expect([name, kept.endedAt, await journals.ids()]).toEqual([
      '2026-12-17_0640_zazen.pulse.json',
      expect.stringMatching(/^2026-12-17T06:4[01]:\d\d\+09:00$/),
      [],
    ]);
  });

  it('whose sit is already kept lose their journal, and add nothing', async () => {
    // #given
    const { journals, store } = await opened();
    const actions = playSimulatedSit();
    const ended = actions.find((action) => action.kind === 'ended');
    await store.keepSit(assembleJournal(journalLines(actions).join('\n'), ended?.kind === 'ended' ? ended.endedAt : '', null));
    await journaled(journals, journalLines(actions));
    const [found] = await unfinishedSits(journals, locks(), RECOVERY);
    if (!found || !('summary' in found)) throw new Error('expected an unfinished sit');
    // #when
    const name = await recoverSit(found, journals, (session) => store.keepSit(session), RECOVERY);
    // #then
    expect([name, (await store.list()).sits.length, await journals.ids()]).toEqual([null, 1, []]);
  });
});
