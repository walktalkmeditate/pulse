/** The database the browser keeps sits in, and small promise wrappers over IndexedDB. */

const DATABASE = 'pulse';
const VERSION = 2;
export const SITS = 'sits';
export const SUMMARIES = 'summaries';
export const TRASH = 'trash';
export const JOURNALS = 'journals';
export const BY_ID = 'id';

/** Another tab holds an older version of the database open, so this one can't update it. */
export class UpgradeBlocked extends Error {}

/**
 * Opens the database, making its stores the first time. The connection closes
 * itself when a newer version is opened in another tab, so this tab never
 * holds an update back; a tab from before that rule can, and then this says so.
 */
export function openDatabase(factory: IDBFactory, version = VERSION): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DATABASE, version);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      const step = (to: number) => event.oldVersion < to && version >= to;
      if (step(1)) {
        db.createObjectStore(SITS, { keyPath: 'file' }).createIndex(BY_ID, 'id', { unique: true });
        db.createObjectStore(SUMMARIES, { keyPath: 'file' });
        db.createObjectStore(TRASH, { keyPath: 'file' });
      }
      if (step(2)) db.createObjectStore(JOURNALS, { autoIncrement: true }).createIndex(BY_ID, 'id');
    };
    request.onblocked = () => reject(new UpgradeBlocked('another tab holds an older version of the database open'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
}

export function requested<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Runs `work` in one transaction and resolves once it has committed. If
 * `work` fails, nothing it did is kept; if the commit fails (a full disk),
 * that failure is the answer.
 */
export async function transact<T>(
  db: IDBDatabase,
  stores: string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  const tx = db.transaction(stores, mode);
  const committed = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new DOMException('The transaction was aborted.', 'AbortError'));
  });
  let result: T;
  try {
    result = await work(tx);
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // Already aborted by the request that failed.
    }
    await committed.catch(() => undefined);
    throw err;
  }
  await committed;
  return result;
}
