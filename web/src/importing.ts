import type { Core, Shelf } from './shelf';
import { StoreError } from './store';
import type { ImportReport, ReadSit } from './types';
import { type Bytes, EntryError, entryBytes, startsAsZip, ZipError, type ZipEntry, zipEntries } from './zip';

/** The most a session file may hold; a day-long sit is about 200 MB. */
export const MAX_SIT_BYTES = 512 * 1024 * 1024;
const SUFFIX = '.pulse.json';
const TOO_LARGE = 'too large to be a sit';
const FULL = 'This browser has no more room for sits.';

/** A sit found in a file: what the report calls it, and how to read its bytes, again if need be. */
interface Candidate {
  label: string;
  /** Its bytes, or nothing when it is larger than a sit can be; throws `EntryError`. */
  read(): Promise<Bytes | null>;
}

/**
 * Adds the sits in one zip or session file to the shelf, by the rules pulse
 * import keeps: a file is a zip by what it holds; only sits are read, and
 * what macOS adds is skipped without a word; nothing is read past `limit`;
 * every sit is checked before any is kept; a sit already here, by id, is
 * counted and skipped. Names inside a zip never name a sit.
 */
export async function importInto(shelf: Shelf, core: Core, file: File, limit = MAX_SIT_BYTES): Promise<ImportReport> {
  const report: ImportReport = { added: [], skipped: 0, invalid: [] };
  const present = await shelf.ids();
  const planned: { candidate: Candidate; read: ReadSit }[] = [];
  for (const candidate of await candidatesIn(file, limit, report)) {
    const checked = await check(candidate, core);
    if (typeof checked === 'string') report.invalid.push({ name: candidate.label, reason: checked });
    else if (present.has(checked.id)) report.skipped += 1;
    else {
      present.add(checked.id);
      planned.push({ candidate, read: checked });
    }
  }
  for (const { candidate, read } of planned) {
    let name: string | null;
    try {
      const bytes = await candidate.read();
      if (bytes === null) throw new Error(`${candidate.label} has grown ${TOO_LARGE}`);
      name = await shelf.keep(read, new Blob([bytes]));
    } catch (err) {
      throw new StoreError('failed', stopped(report.added, err), report.added);
    }
    if (name === null) report.skipped += 1;
    else report.added.push(name);
  }
  return report;
}

async function candidatesIn(file: File, limit: number, report: ImportReport): Promise<Candidate[]> {
  if (!(await startsAsZip(file))) {
    return [{ label: file.name, read: async () => (file.size > limit ? null : new Uint8Array(await file.arrayBuffer())) }];
  }
  let entries: ZipEntry[];
  try {
    entries = await zipEntries(file);
  } catch (err) {
    if (!(err instanceof ZipError)) throw err;
    report.invalid.push({ name: file.name, reason: `not a zip pulse can open (${err.message})` });
    return [];
  }
  return entries
    .filter((entry) => isSit(entry.name))
    .map((entry) => ({ label: entry.name, read: () => entryBytes(file, entry, limit) }));
}

/** The sit a candidate holds, or why it isn't one. */
async function check(candidate: Candidate, core: Core): Promise<ReadSit | string> {
  let bytes: Bytes | null;
  try {
    bytes = await candidate.read();
  } catch (err) {
    if (err instanceof EntryError) return err.message;
    throw err;
  }
  if (bytes === null) return TOO_LARGE;
  try {
    return core.readSit(bytes);
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/** Entries that are sits: not folders, not other files, and not what macOS adds when it zips a folder. */
function isSit(name: string): boolean {
  const parts = name.split(/[/\\]/);
  const last = parts.at(-1) ?? '';
  return last.endsWith(SUFFIX) && !last.startsWith('._') && !parts.includes('__MACOSX');
}

function stopped(added: string[], err: unknown): string {
  const sits = added.length === 1 ? 'sit' : 'sits';
  const soFar =
    added.length === 0
      ? 'The import stopped before adding any sits'
      : `The import stopped after adding ${added.length} ${sits} (${added.join(', ')})`;
  if (err instanceof DOMException && err.name === 'QuotaExceededError') return `${FULL} ${soFar}.`;
  return `${soFar}: ${err instanceof Error ? err.message : String(err)}`;
}
