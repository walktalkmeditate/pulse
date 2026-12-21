import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { JOURNALS, openDatabase, requested, SITS, SUMMARIES, TRASH, transact, UpgradeBlocked } from './idb';

/** A connection as a tab from before this version holds it: version 1, and deaf to upgrades. */
function oldTab(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve) => {
    const request = factory.open('pulse', 1);
    request.onsuccess = () => resolve(request.result);
  });
}

describe('the database', () => {
  it('steps aside when a newer version is opened in another tab, so an update is never blocked', async () => {
    // #given
    const factory = new IDBFactory();
    await openDatabase(factory);
    // #when
    const outcome = await new Promise<string>((resolve) => {
      const newer = factory.open('pulse', 3);
      newer.onsuccess = () => {
        newer.result.close();
        resolve('opened');
      };
      newer.onblocked = () => resolve('blocked');
    });
    // #then
    expect(outcome).toBe('opened');
  });

  it('keeps its stores when it is upgraded, making them only the first time', async () => {
    // #given
    const factory = new IDBFactory();
    await openDatabase(factory);
    // #when
    const upgraded = await openDatabase(factory, 3);
    // #then
    expect([upgraded.version, [...upgraded.objectStoreNames].sort()]).toEqual([3, [JOURNALS, SITS, SUMMARIES, TRASH]]);
  });

  it('says another tab is in the way when one holds the old version open during an update', async () => {
    // #given
    const factory = new IDBFactory();
    const old = await oldTab(factory);
    // #when
    const err = await openDatabase(factory).catch((e: unknown) => e);
    // #then
    expect(err).toBeInstanceOf(UpgradeBlocked);
    old.close();
  });

  it('gains a store for journals when opened after version 1, keeping its sits', async () => {
    // #given
    const factory = new IDBFactory();
    const first = await openDatabase(factory, 1);
    await transact(first, [SITS], 'readwrite', (tx) =>
      requested(tx.objectStore(SITS).add({ file: 'a.pulse.json', id: 'a', bytes: new Blob(['{}']) })),
    );
    // #when
    const second = await openDatabase(factory);
    const kept = await transact(second, [SITS], 'readonly', (tx) => requested(tx.objectStore(SITS).count()));
    // #then
    expect([second.version, [...second.objectStoreNames].includes(JOURNALS), kept]).toEqual([2, true, 1]);
  });
});
