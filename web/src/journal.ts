import { BY_ID, JOURNALS, openDatabase, requested, transact } from './idb';

/** How often a sit's new journal lines are kept, as the CLI flushes its journal. */
export const FLUSH_EVERY_SECS = 2;

interface Chunk {
  id: string;
  text: string;
}

/**
 * The journals of sits in progress or cut short, each kept as chunks of its
 * lines in the order they were written, so nothing written is rewritten.
 */
export class Journals {
  constructor(private readonly db: IDBDatabase) {}

  static async open(factory: IDBFactory): Promise<Journals> {
    return new Journals(await openDatabase(factory));
  }

  writer(id: string): JournalWriter {
    return new JournalWriter(this.db, id);
  }

  /** Sit `id`'s whole journal, its lines in order; empty when there is none. */
  async text(id: string): Promise<string> {
    const chunks = await transact(this.db, [JOURNALS], 'readonly', (tx) =>
      requested<Chunk[]>(tx.objectStore(JOURNALS).index(BY_ID).getAll(id)),
    );
    return chunks.map((chunk) => chunk.text).join('\n');
  }

  /** The id of every sit with a journal. */
  async ids(): Promise<string[]> {
    return transact(this.db, [JOURNALS], 'readonly', (tx) => {
      const ids: string[] = [];
      return new Promise<string[]>((resolve, reject) => {
        const request = tx.objectStore(JOURNALS).index(BY_ID).openKeyCursor(null, 'nextunique');
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return resolve(ids);
          ids.push(String(cursor.key));
          cursor.continue();
        };
        request.onerror = () => reject(request.error);
      });
    });
  }

  async remove(id: string): Promise<void> {
    await transact(this.db, [JOURNALS], 'readwrite', async (tx) => {
      const store = tx.objectStore(JOURNALS);
      for (const key of await requested(store.index(BY_ID).getAllKeys(id))) await requested(store.delete(key));
    });
  }
}

/** One sit's journal as it is written: lines gathered, then kept a chunk at a time. */
export class JournalWriter {
  private pending: string[] = [];
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly db: IDBDatabase,
    readonly id: string,
  ) {}

  add(line: string): void {
    this.pending.push(line);
  }

  /** Keeps the lines added since the last flush as one chunk; resolves once every chunk so far is kept. */
  flush(): Promise<void> {
    if (this.pending.length > 0) {
      const chunk: Chunk = { id: this.id, text: this.pending.join('\n') };
      this.pending = [];
      this.writing = this.writing.then(() =>
        transact(this.db, [JOURNALS], 'readwrite', async (tx) => {
          await requested(tx.objectStore(JOURNALS).add(chunk));
        }),
      );
    }
    return this.writing;
  }
}
