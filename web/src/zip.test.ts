import { describe, expect, it } from 'vitest';
import cliExportUrl from './fixtures/cli-export.zip?inline';
import finderUrl from './fixtures/finder.zip?inline';
import zip64Url from './fixtures/zip64.zip?inline';
import { type Bytes, crc32, EntryError, entryBytes, startsAsZip, ZipError, type ZipEntry, writeZip, zipEntries } from './zip';

const SITS = [
  'sits/2026-12-15_0530_metta.pulse.json',
  'sits/2026-12-16_2110_breath.pulse.json',
  'sits/2026-12-17_0640_zazen.pulse.json',
];
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END64 = 0x06064b50;
const NO_LIMIT = 512 * 1024 * 1024;
const text = new TextDecoder();

async function fixture(url: string): Promise<Blob> {
  return (await fetch(url)).blob();
}

async function bytesOf(blob: Blob): Promise<Bytes> {
  return new Uint8Array(await blob.arrayBuffer());
}

/** Where `signature` first appears in `bytes`, or -1. */
function find(bytes: Uint8Array, signature: number): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 0; at + 4 <= bytes.length; at += 1) {
    if (view.getUint32(at, true) === signature) return at;
  }
  return -1;
}

/** `zip` with one record changed in place: `edit` gets the bytes and the record's position. */
async function edited(zip: Blob, signature: number, edit: (view: DataView, at: number) => void): Promise<Blob> {
  const bytes = await bytesOf(zip);
  edit(new DataView(bytes.buffer), find(bytes, signature));
  return new Blob([bytes]);
}

function files(...contents: string[]): { name: string; data: Blob }[] {
  return contents.map((content, i) => ({ name: `sits/${i}.pulse.json`, data: new Blob([content]) }));
}

async function onlyEntry(zip: Blob): Promise<ZipEntry> {
  const [entry] = await zipEntries(zip);
  if (!entry) throw new Error('expected an entry');
  return entry;
}

async function sitsIn(zip: Blob): Promise<Map<string, string>> {
  const sits = new Map<string, string>();
  for (const entry of await zipEntries(zip)) {
    if (!SITS.includes(entry.name)) continue;
    const bytes = await entryBytes(zip, entry, NO_LIMIT);
    sits.set(entry.name, bytes ? text.decode(bytes) : '');
  }
  return sits;
}

async function failure<E extends Error>(promise: Promise<unknown>, kind: new (...args: never[]) => E): Promise<E> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof kind) return err;
    throw err;
  }
  throw new Error(`expected a ${kind.name}`);
}

describe('reading a zip', () => {
  it('lists every entry of a zip made by pulse export, and reads each sit', async () => {
    // #given
    const zip = await fixture(cliExportUrl);
    // #when
    const entries = await zipEntries(zip);
    const sits = await sitsIn(zip);
    // #then
    expect(entries.map((entry) => entry.name)).toEqual(SITS);
    expect(entries.every((entry) => entry.method === 8)).toBe(true);
    expect([...sits.values()].map((sit) => JSON.parse(sit).format)).toEqual([
      'pulse-session',
      'pulse-session',
      'pulse-session',
    ]);
  });

  it('reads a zip as Finder makes it, with folders, resource forks and data descriptors', async () => {
    // #given
    const zip = await fixture(finderUrl);
    // #when
    const entries = await zipEntries(zip);
    // #then
    expect(entries.map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['sits/', '__MACOSX/sits/._2026-12-17_0640_zazen.pulse.json', ...SITS]),
    );
    expect(entries.some((entry) => (entry.flags & 0x8) !== 0)).toBe(true);
    expect(await sitsIn(zip)).toEqual(await sitsIn(await fixture(cliExportUrl)));
  });

  it('reads a zip64 zip made by Info-ZIP, its sits stored rather than compressed', async () => {
    // #given
    const zip = await fixture(zip64Url);
    // #when
    const sits = (await zipEntries(zip)).filter((entry) => SITS.includes(entry.name));
    // #then
    expect(sits.map((entry) => entry.method)).toEqual([0, 0, 0]);
    expect(await sitsIn(zip)).toEqual(await sitsIn(await fixture(cliExportUrl)));
  });

  it('reads back what it writes, in the usual form and in the zip64 form', async () => {
    // #given
    const written = files('{"one":1}', 'a longer second file, '.repeat(500), '');
    // #when
    const usual = await writeZip(written);
    const wide = await writeZip(written, { zip64: true });
    // #then
    for (const zip of [usual, wide]) {
      const entries = await zipEntries(zip);
      expect(entries.map((entry) => [entry.name, entry.size])).toEqual([
        ['sits/0.pulse.json', 9],
        ['sits/1.pulse.json', 11000],
        ['sits/2.pulse.json', 0],
      ]);
      const read = await Promise.all(entries.map(async (entry) => text.decode((await entryBytes(zip, entry, NO_LIMIT)) ?? undefined)));
      expect(read).toEqual(['{"one":1}', 'a longer second file, '.repeat(500), '']);
    }
  });

  it('keeps a name as the CLI reads it, as UTF-8', async () => {
    // #given
    const zip = await writeZip([{ name: 'sits/café.pulse.json', data: new Blob(['x']) }]);
    // #when
    const entry = await onlyEntry(zip);
    // #then
    expect(entry.name).toBe('sits/café.pulse.json');
  });

  it('tells a zip by what it holds, not by its name', async () => {
    // #given
    const zip = new File([await writeZip(files('x'))], 'sits.json');
    const session = new File(['{"format":"pulse-session"}'], 'sits.zip');
    // #when
    const answers = await Promise.all([zip, session, new File([], 'empty.zip')].map(startsAsZip));
    // #then
    expect(answers).toEqual([true, false, false]);
  });
});

describe('reading an entry', () => {
  it('gives nothing for an entry stated larger than the limit, without reading it', async () => {
    // #given
    const zip = await writeZip(files('a sit'.repeat(100)));
    const bytes = await bytesOf(zip);
    bytes.fill(0xff, 30 + 'sits/0.pulse.json'.length, find(bytes, CENTRAL));
    const claiming = await edited(new Blob([bytes]), CENTRAL, (view, at) => view.setUint32(at + 24, 0x7fffffff, true));
    // #when
    const read = await entryBytes(claiming, await onlyEntry(claiming), 1_000_000);
    // #then
    expect(read).toBeNull();
  });

  it('gives nothing for an entry that holds more than it claims', async () => {
    // #given
    const zip = await writeZip(files('a sit'.repeat(100)));
    const lying = await edited(zip, CENTRAL, (view, at) => view.setUint32(at + 24, 10, true));
    // #when
    const read = await entryBytes(lying, await onlyEntry(lying), NO_LIMIT);
    // #then
    expect(read).toBeNull();
  });

  it('reads an entry exactly as large as the limit', async () => {
    // #given
    const zip = await writeZip(files('12345'));
    // #when
    const read = await entryBytes(zip, await onlyEntry(zip), 5);
    // #then
    expect(read && text.decode(read)).toBe('12345');
  });

  it('says an entry is damaged when its checksum is wrong', async () => {
    // #given
    const zip = await writeZip(files('a sit'));
    const wrong = await edited(zip, CENTRAL, (view, at) => view.setUint32(at + 16, 12345, true));
    // #when
    const err = await failure(entryBytes(wrong, await onlyEntry(wrong), NO_LIMIT), EntryError);
    // #then
    expect(err.message).toBe('damaged inside the zip');
  });

  it('says an entry is damaged when its compressed data is broken', async () => {
    // #given
    const zip = await writeZip(files('a sit that compresses, '.repeat(200)));
    const bytes = await bytesOf(zip);
    const dataStart = 30 + 'sits/0.pulse.json'.length;
    bytes.fill(0xff, dataStart + 4, dataStart + 40);
    const broken = new Blob([bytes]);
    // #when
    const err = await failure(entryBytes(broken, await onlyEntry(broken), NO_LIMIT), EntryError);
    // #then
    expect(err.message).toBe('damaged inside the zip');
  });

  it('refuses an encrypted entry', async () => {
    // #given
    const zip = await writeZip(files('a sit'));
    const locked = await edited(zip, CENTRAL, (view, at) => view.setUint16(at + 8, view.getUint16(at + 8, true) | 1, true));
    // #when
    const err = await failure(entryBytes(locked, await onlyEntry(locked), NO_LIMIT), EntryError);
    // #then
    expect(err.message).toBe('encrypted; pulse can’t open it');
  });

  it('refuses an entry compressed in a way it can’t read', async () => {
    // #given
    const zip = await writeZip(files('a sit'));
    const bzip2 = await edited(zip, CENTRAL, (view, at) => view.setUint16(at + 10, 12, true));
    // #when
    const err = await failure(entryBytes(bzip2, await onlyEntry(bzip2), NO_LIMIT), EntryError);
    // #then
    expect(err.message).toBe('compressed in a way pulse can’t read');
  });
});

describe('a zip that can’t be opened', () => {
  it('is cut short when its directory is missing', async () => {
    // #given
    const zip = await writeZip(files('a sit', 'another sit'));
    const cut = zip.slice(0, zip.size - 10);
    // #when
    const err = await failure(zipEntries(cut), ZipError);
    // #then
    expect(err.message).toBe('its directory is missing; it may be cut short');
  });

  it('is cut short when its directory points past its end', async () => {
    // #given
    const zip = await writeZip(files('a sit'));
    const pointing = await edited(zip, END, (view, at) => view.setUint32(at + 16, 999_999, true));
    // #when
    const err = await failure(zipEntries(pointing), ZipError);
    // #then
    expect(err.message).toBe('its directory points past its end; it may be cut short');
  });

  it('is damaged when its directory doesn’t hold what it says', async () => {
    // #given
    const zip = await writeZip(files('a sit'));
    const counted = await edited(zip, END, (view, at) => {
      view.setUint16(at + 8, 2, true);
      view.setUint16(at + 10, 2, true);
    });
    // #when
    const err = await failure(zipEntries(counted), ZipError);
    // #then
    expect(err.message).toBe('its directory is damaged');
  });

  it('is split across several files', async () => {
    // #given
    const zip = await writeZip(files('a sit'));
    const split = await edited(zip, END, (view, at) => view.setUint16(at + 4, 1, true));
    // #when
    const err = await failure(zipEntries(split), ZipError);
    // #then
    expect(err.message).toBe('it is split across several files');
  });
});

describe('writing a zip', () => {
  it('compresses with Deflate and dates every entry 1980-01-01, as pulse export does', async () => {
    // #given
    const zip = await writeZip(files('a sit'));
    // #when
    const bytes = await bytesOf(zip);
    const view = new DataView(bytes.buffer);
    const at = find(bytes, CENTRAL);
    // #then
    expect([view.getUint16(at + 10, true), view.getUint16(at + 12, true), view.getUint16(at + 14, true)]).toEqual([
      8, 0, 0x21,
    ]);
  });

  it('writes zip64 records only when asked to or when it must', async () => {
    // #given
    const written = files('a sit');
    // #when
    const usual = await bytesOf(await writeZip(written));
    const wide = await bytesOf(await writeZip(written, { zip64: true }));
    // #then
    expect([find(usual, END64), find(wide, END64) > 0]).toEqual([-1, true]);
  });
});

describe('the checksum', () => {
  it('is the standard CRC-32, and continues across pieces', () => {
    // #given
    const all = new TextEncoder().encode('123456789');
    // #when
    const whole = crc32(all);
    const pieces = crc32(all.subarray(4), crc32(all.subarray(0, 4)));
    // #then
    expect([whole, pieces]).toEqual([0xcbf43926, 0xcbf43926]);
  });
});
