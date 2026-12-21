import { importInto } from './importing';
import { type Core, Shelf } from './shelf';
import { type SessionStore, StoreError } from './store';
import type { ImportReport, Listing } from './types';
import { writeZip } from './zip';

const NO_SITS = 'no sits to export';

/** Sits kept in this browser, for the website, where no folder lies behind the page. */
export class BrowserStore implements SessionStore {
  readonly kind = 'browser';

  constructor(
    private readonly shelf: Shelf,
    private readonly core: Core,
    private readonly today: () => Date = () => new Date(),
  ) {}

  static async open(factory: IDBFactory, core: Core, today?: () => Date): Promise<BrowserStore> {
    return new BrowserStore(await Shelf.open(factory, core), core, today);
  }

  list(): Promise<Listing> {
    return this.shelf.list();
  }

  get(file: string): Promise<string> {
    return this.shelf.get(file);
  }

  trash(file: string): Promise<string> {
    return this.shelf.trash(file);
  }

  restore(name: string): Promise<string> {
    return this.shelf.restore(name);
  }

  /** Every sit, not the trash, as `sits/<name>` in a zip named for today, as pulse export writes it. */
  async exportAll(): Promise<{ blob: Blob; name: string }> {
    const sits = await this.shelf.every();
    if (sits.length === 0) throw new StoreError('failed', NO_SITS);
    const blob = await writeZip(sits.map((sit) => ({ name: `sits/${sit.file}`, data: sit.bytes })));
    return { blob, name: exportName(this.today()) };
  }

  importFile(file: File): Promise<ImportReport> {
    return importInto(this.shelf, this.core, file);
  }

  /** Keeps a session recorded in this browser; answers its name, or nothing when it is already kept. */
  async keepSit(session: string): Promise<string | null> {
    const bytes = new TextEncoder().encode(session);
    return this.shelf.keep(this.core.readSit(bytes), new Blob([bytes]));
  }
}

/** `pulse-sits-YYYY-MM-DD.zip` for `day`'s local date. */
export function exportName(day: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `pulse-sits-${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}.zip`;
}
