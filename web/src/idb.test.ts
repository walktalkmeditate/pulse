import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { openDatabase, SITS, SUMMARIES, TRASH, UpgradeBlocked } from './idb';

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
      const newer = factory.open('pulse', 2);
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
    const upgraded = await openDatabase(factory, 2);
    // #then
    expect([upgraded.version, [...upgraded.objectStoreNames].sort()]).toEqual([2, [SITS, SUMMARIES, TRASH]]);
  });

  it('says another tab is in the way when one holds the old version open during an update', async () => {
    // #given
    const factory = new IDBFactory();
    const old = await oldTab(factory);
    // #when
    const err = await openDatabase(factory, 2).catch((e: unknown) => e);
    // #then
    expect(err).toBeInstanceOf(UpgradeBlocked);
    old.close();
  });
});
