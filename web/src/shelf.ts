import { BY_ID, openDatabase, requested, SITS, SUMMARIES, TRASH, transact } from './idb';
import { GONE, StoreError } from './store';
import type { Listed, Listing, ReadSit } from './types';
import type { Bytes } from './zip';

const SUFFIX = '.pulse.json';
const ALREADY_HERE = 'That sit is already here.';

/** What the shelf needs from pulse's core. */
export interface Core {
  /** Checks a session file's bytes; throws the core's reason when they aren't a sit. */
  readSit(bytes: Bytes): ReadSit;
  analysisVersion(): number;
}

/** A sit as the browser keeps it: its file's exact bytes, under the name the CLI would give it. */
export interface Shelved {
  file: string;
  id: string;
  bytes: Blob;
}

/**
 * The sits this browser keeps, in IndexedDB: each sit with what a list keeps
 * of it, and a trash that is never emptied. A sit's id is kept once only, so
 * two tabs can never keep the same sit twice.
 */
export class Shelf {
  constructor(
    private readonly db: IDBDatabase,
    private readonly core: Core,
  ) {}

  static async open(factory: IDBFactory, core: Core): Promise<Shelf> {
    return new Shelf(await openDatabase(factory), core);
  }

  /** Every sit newest first, rebuilding summaries an older analysis made; sits that can't be read are problems. */
  async list(): Promise<Listing> {
    const { kept, summaries } = await transact(this.db, [SITS, SUMMARIES], 'readonly', async (tx) => ({
      kept: await requested<Shelved[]>(tx.objectStore(SITS).getAll()),
      summaries: await requested<Listed[]>(tx.objectStore(SUMMARIES).getAll()),
    }));
    const version = this.core.analysisVersion();
    const fresh = new Map(
      summaries.filter((listed) => listed.summary.analysisVersion === version).map((listed) => [listed.file, listed]),
    );
    const listing: Listing = { sits: [], problems: [] };
    for (const sit of kept) {
      try {
        listing.sits.push(fresh.get(sit.file) ?? (await this.summarize(sit)));
      } catch (err) {
        listing.problems.push(`${sit.file}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    listing.sits.sort((a, b) => descending(a.summary.startedAt, b.summary.startedAt) || descending(a.file, b.file));
    return listing;
  }

  async get(file: string): Promise<string> {
    const sit = await transact(this.db, [SITS], 'readonly', (tx) =>
      requested<Shelved | undefined>(tx.objectStore(SITS).get(file)),
    );
    if (!sit) throw new StoreError('missing', GONE);
    return sit.bytes.text();
  }

  /** Moves a sit to the trash under a name free there; returns that name. */
  async trash(file: string): Promise<string> {
    return transact(this.db, [SITS, SUMMARIES, TRASH], 'readwrite', async (tx) => {
      const sit = await requested<Shelved | undefined>(tx.objectStore(SITS).get(file));
      if (!sit) throw new StoreError('missing', GONE);
      const name = freeName(file, await requested(tx.objectStore(TRASH).getAllKeys()));
      await requested(tx.objectStore(TRASH).add({ ...sit, file: name }));
      await requested(tx.objectStore(SITS).delete(file));
      await requested(tx.objectStore(SUMMARIES).delete(file));
      return name;
    });
  }

  /** Moves a sit back from the trash under a name free among the sits; its summary is rebuilt when next listed. */
  async restore(name: string): Promise<string> {
    return transact(this.db, [SITS, TRASH], 'readwrite', async (tx) => {
      const sit = await requested<Shelved | undefined>(tx.objectStore(TRASH).get(name));
      if (!sit) throw new StoreError('missing', GONE);
      if ((await requested(tx.objectStore(SITS).index(BY_ID).count(sit.id))) > 0) {
        throw new StoreError('failed', ALREADY_HERE);
      }
      const file = freeName(name, await requested(tx.objectStore(SITS).getAllKeys()));
      await requested(tx.objectStore(SITS).add({ ...sit, file }));
      await requested(tx.objectStore(TRASH).delete(name));
      return file;
    });
  }

  /** The ids of the sits kept now, leaving out the trash. */
  async ids(): Promise<Set<string>> {
    const kept = await transact(this.db, [SITS], 'readonly', (tx) =>
      requested<Shelved[]>(tx.objectStore(SITS).getAll()),
    );
    return new Set(kept.map((sit) => sit.id));
  }

  /**
   * Keeps a sit and what a list keeps of it, together, under its name or the
   * next free one; returns that name, or nothing when its id is already kept.
   */
  async keep(read: ReadSit, bytes: Blob): Promise<string | null> {
    try {
      return await transact(this.db, [SITS, SUMMARIES], 'readwrite', async (tx) => {
        const file = freeName(read.name, await requested(tx.objectStore(SITS).getAllKeys()));
        await requested(tx.objectStore(SITS).add({ file, id: read.id, bytes } satisfies Shelved));
        await requested(
          tx.objectStore(SUMMARIES).put({ file, summary: read.summary, seal: read.seal, curve: read.curve } satisfies Listed),
        );
        return file;
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'ConstraintError') return null;
      throw err;
    }
  }

  /** Every kept sit, in file-name order. */
  async every(): Promise<Shelved[]> {
    return transact(this.db, [SITS], 'readonly', (tx) => requested<Shelved[]>(tx.objectStore(SITS).getAll()));
  }

  private async summarize(sit: Shelved): Promise<Listed> {
    const read = this.core.readSit(new Uint8Array(await sit.bytes.arrayBuffer()));
    const listed: Listed = { file: sit.file, summary: read.summary, seal: read.seal, curve: read.curve };
    await transact(this.db, [SITS, SUMMARIES], 'readwrite', async (tx) => {
      if (await requested(tx.objectStore(SITS).getKey(sit.file))) {
        await requested(tx.objectStore(SUMMARIES).put(listed));
      }
    });
    return listed;
  }
}

/** `name`, or the first of `name-2`, `name-3`… that isn't taken, as the CLI names files. */
function freeName(name: string, taken: IDBValidKey[]): string {
  const names = new Set(taken.map(String));
  if (!names.has(name)) return name;
  const stem = name.endsWith(SUFFIX) ? name.slice(0, -SUFFIX.length) : name;
  for (let n = 2; ; n += 1) {
    const candidate = `${stem}-${n}${SUFFIX}`;
    if (!names.has(candidate)) return candidate;
  }
}

/** Orders by character codes, as the CLI does, largest first. */
function descending(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? 1 : -1;
}
