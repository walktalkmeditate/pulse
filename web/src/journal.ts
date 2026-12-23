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
        // Not a 'nextunique' cursor, which Safari can't open on an empty index.
        const request = tx.objectStore(JOURNALS).index(BY_ID).openKeyCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return resolve(ids);
          const id = String(cursor.key);
          if (ids.at(-1) !== id) ids.push(id);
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

  /**
   * Keeps the lines not kept yet as one chunk, after every chunk before it;
   * resolves once they are kept. Lines the browser refused stay, to be kept
   * with the next flush.
   */
  flush(): Promise<void> {
    const kept = this.writing.then(async () => {
      const count = this.pending.length;
      if (count === 0) return;
      const chunk: Chunk = { id: this.id, text: this.pending.slice(0, count).join('\n') };
      await transact(this.db, [JOURNALS], 'readwrite', async (tx) => {
        await requested(tx.objectStore(JOURNALS).add(chunk));
      });
      this.pending.splice(0, count);
    });
    this.writing = kept.catch(() => undefined);
    return kept;
  }

  /** Whether every line added so far is kept; ask once the last flush has settled. */
  get complete(): boolean {
    return this.pending.length === 0;
  }
}
