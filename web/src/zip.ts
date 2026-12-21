/**
 * The zip container, read and written here while the browser does the
 * compressing. Entries are read where they lie in the file, one at a time, so
 * a large zip never has to be in memory at once.
 */

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END64 = 0x06064b50;
const LOCATOR64 = 0x07064b50;
const LOCAL_LEN = 30;
const CENTRAL_LEN = 46;
const END_LEN = 22;
const END64_LEN = 56;
const LOCATOR64_LEN = 20;
const MAX_COMMENT = 0xffff;
const MAX16 = 0xffff;
const MAX32 = 0xffffffff;
const ZIP64_EXTRA = 0x0001;
const ZIP64_LOCAL_EXTRA_LEN = 16;
const ZIP64_CENTRAL_EXTRA_LEN = 24;
const STORED = 0;
const DEFLATED = 8;
const ENCRYPTED = 0x0001;
const UTF8_NAMES = 0x0800;
const VERSION = 20;
const VERSION_ZIP64 = 45;
const DOS_1980_01_01 = 0x0021;

const NO_DIRECTORY = 'its directory is missing; it may be cut short';
const PAST_END = 'its directory points past its end; it may be cut short';
const SPLIT = 'it is split across several files';
const BAD_DIRECTORY = 'its directory is damaged';
const DAMAGED = 'damaged inside the zip';
const ENCRYPTED_ENTRY = 'encrypted; pulse can’t open it';
const UNKNOWN_METHOD = 'compressed in a way pulse can’t read';

/** Bytes in memory of their own, which a Blob can be made from. */
export type Bytes = Uint8Array<ArrayBuffer>;

export interface ZipEntry {
  name: string;
  method: number;
  flags: number;
  crc: number;
  compressedSize: number;
  size: number;
  offset: number;
}

export interface ZipFile {
  name: string;
  data: Blob;
}

/** Why a whole zip can't be opened. */
export class ZipError extends Error {}

/** Why one entry of a zip can't be read. */
export class EntryError extends Error {}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** The CRC-32 of `bytes`, continuing from `crc` for data that comes in pieces. */
export function crc32(bytes: Uint8Array, crc = 0): number {
  let c = crc ^ MAX32;
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ MAX32) >>> 0;
}

export async function startsAsZip(file: Blob): Promise<boolean> {
  const start = await bytesOf(file, 0, 4);
  return start.length === 4 && u32(start, 0) === LOCAL;
}

/** Every entry the zip's directory lists. Throws `ZipError` when the zip can't be opened. */
export async function zipEntries(zip: Blob): Promise<ZipEntry[]> {
  const tailStart = Math.max(0, zip.size - END_LEN - MAX_COMMENT);
  const tail = await bytesOf(zip, tailStart, zip.size);
  const at = endRecordIn(tail);
  if (at === null) throw new ZipError(NO_DIRECTORY);
  const endAt = tailStart + at;
  let split = u16(tail, at + 4) !== 0 || u16(tail, at + 6) !== 0;
  let count = u16(tail, at + 10);
  let size = u32(tail, at + 12);
  let offset = u32(tail, at + 16);
  let directoryEnd = endAt;
  const locator = await bytesOf(zip, Math.max(0, endAt - LOCATOR64_LEN), endAt);
  if (locator.length === LOCATOR64_LEN && u32(locator, 0) === LOCATOR64) {
    const recordAt = u64(locator, 8);
    const record = await bytesOf(zip, recordAt, recordAt + END64_LEN);
    if (record.length < END64_LEN || u32(record, 0) !== END64) throw new ZipError(BAD_DIRECTORY);
    split = u32(locator, 4) !== 0 || u32(locator, 16) > 1 || u32(record, 16) !== 0 || u32(record, 20) !== 0;
    count = u64(record, 32);
    size = u64(record, 40);
    offset = u64(record, 48);
    directoryEnd = recordAt;
  }
  if (split) throw new ZipError(SPLIT);
  if (offset + size > directoryEnd) throw new ZipError(PAST_END);
  return centralEntries(await bytesOf(zip, offset, offset + size), count);
}

/**
 * An entry's bytes, checked against its checksum; nothing when it is stated
 * as larger than `limit`, or holds more than it claims. Throws `EntryError`
 * when the entry can't be read.
 */
export async function entryBytes(zip: Blob, entry: ZipEntry, limit: number): Promise<Bytes | null> {
  if (entry.size > limit) return null;
  if (entry.flags & ENCRYPTED) throw new EntryError(ENCRYPTED_ENTRY);
  if (entry.method !== STORED && entry.method !== DEFLATED) throw new EntryError(UNKNOWN_METHOD);
  const local = await bytesOf(zip, entry.offset, entry.offset + LOCAL_LEN);
  if (local.length < LOCAL_LEN || u32(local, 0) !== LOCAL) throw new EntryError(DAMAGED);
  const start = entry.offset + LOCAL_LEN + u16(local, 26) + u16(local, 28);
  const end = start + entry.compressedSize;
  if (end > zip.size) throw new EntryError(DAMAGED);
  const data = zip.slice(start, end).stream();
  const stream = entry.method === DEFLATED ? data.pipeThrough(new DecompressionStream('deflate-raw')) : data;
  const bytes = await gathered(stream, entry.size);
  if (bytes === null) return null;
  if (bytes.length !== entry.size || crc32(bytes) !== entry.crc) throw new EntryError(DAMAGED);
  return bytes;
}

/**
 * A zip of `files`, each compressed with Deflate and dated 1980-01-01 as
 * pulse export writes them. Zip64 records are written only when sizes or
 * offsets don't fit, or when `zip64` asks for them.
 */
export async function writeZip(files: ZipFile[], options: { zip64?: boolean } = {}): Promise<Blob> {
  const parts: BlobPart[] = [];
  const directory: Bytes[] = [];
  let offset = 0;
  for (const file of files) {
    const { compressed, crc, size } = await deflated(file.data);
    const name = encoder.encode(file.name);
    const wide = options.zip64 === true || size >= MAX32 || compressed.size >= MAX32 || offset >= MAX32;
    const sized = { name, crc, size, compressedSize: compressed.size, wide };
    const local = localHeader(sized);
    parts.push(local, compressed);
    directory.push(centralHeader({ ...sized, offset }));
    offset += local.length + compressed.size;
  }
  const directorySize = directory.reduce((sum, header) => sum + header.length, 0);
  parts.push(...directory);
  const wide = options.zip64 === true || files.length >= MAX16 || offset >= MAX32 || directorySize >= MAX32;
  if (wide) parts.push(end64(files.length, directorySize, offset), locator64(offset + directorySize));
  parts.push(endRecord(files.length, directorySize, offset, wide));
  return new Blob(parts, { type: 'application/zip' });
}

function endRecordIn(tail: Uint8Array): number | null {
  for (let at = tail.length - END_LEN; at >= 0; at -= 1) {
    if (u32(tail, at) === END && at + END_LEN + u16(tail, at + 20) <= tail.length) return at;
  }
  return null;
}

function centralEntries(directory: Uint8Array, count: number): ZipEntry[] {
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let i = 0; i < count; i += 1) {
    if (at + CENTRAL_LEN > directory.length || u32(directory, at) !== CENTRAL) throw new ZipError(BAD_DIRECTORY);
    const nameEnd = at + CENTRAL_LEN + u16(directory, at + 28);
    const extraEnd = nameEnd + u16(directory, at + 30);
    const next = extraEnd + u16(directory, at + 32);
    if (next > directory.length) throw new ZipError(BAD_DIRECTORY);
    const entry: ZipEntry = {
      name: decoder.decode(directory.subarray(at + CENTRAL_LEN, nameEnd)),
      flags: u16(directory, at + 8),
      method: u16(directory, at + 10),
      crc: u32(directory, at + 16),
      compressedSize: u32(directory, at + 20),
      size: u32(directory, at + 24),
      offset: u32(directory, at + 42),
    };
    entries.push(widened(entry, directory.subarray(nameEnd, extraEnd)));
    at = next;
  }
  return entries;
}

/** An entry whose sizes or offset didn't fit 32 bits, with them read from its zip64 extra field. */
function widened(entry: ZipEntry, extra: Uint8Array): ZipEntry {
  if (entry.size !== MAX32 && entry.compressedSize !== MAX32 && entry.offset !== MAX32) return entry;
  for (let at = 0; at + 4 <= extra.length; at += 4 + u16(extra, at + 2)) {
    if (u16(extra, at) !== ZIP64_EXTRA) continue;
    let field = at + 4;
    const end = Math.min(field + u16(extra, at + 2), extra.length);
    const next = (stated: number): number => {
      if (stated !== MAX32) return stated;
      if (field + 8 > end) throw new ZipError(BAD_DIRECTORY);
      field += 8;
      return u64(extra, field - 8);
    };
    const size = next(entry.size);
    const compressedSize = next(entry.compressedSize);
    return { ...entry, size, compressedSize, offset: next(entry.offset) };
  }
  throw new ZipError(BAD_DIRECTORY);
}

/**
 * Everything `stream` holds, read straight into one buffer of `size` bytes, so
 * an entry is never in memory twice; nothing once it holds more, or when this
 * device can't hold that much at once.
 */
async function gathered(stream: ReadableStream<Uint8Array>, size: number): Promise<Bytes | null> {
  let bytes: Bytes;
  try {
    bytes = new Uint8Array(size);
  } catch {
    return null;
  }
  const reader = stream.getReader();
  let length = 0;
  for (;;) {
    let read: ReadableStreamReadResult<Uint8Array>;
    try {
      read = await reader.read();
    } catch {
      throw new EntryError(DAMAGED);
    }
    if (read.done) return bytes.subarray(0, length);
    if (length + read.value.length > size) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    bytes.set(read.value, length);
    length += read.value.length;
  }
}

async function deflated(data: Blob): Promise<{ compressed: Blob; crc: number; size: number }> {
  let crc = 0;
  let size = 0;
  const counted = data.stream().pipeThrough(
    new TransformStream<Bytes, Bytes>({
      transform(chunk, out) {
        crc = crc32(chunk, crc);
        size += chunk.length;
        out.enqueue(chunk);
      },
    }),
  );
  const compressed = await new Response(counted.pipeThrough(new CompressionStream('deflate-raw'))).blob();
  return { compressed, crc, size };
}

interface Sized {
  name: Bytes;
  crc: number;
  size: number;
  compressedSize: number;
  wide: boolean;
}

function localHeader({ name, crc, size, compressedSize, wide }: Sized): Bytes {
  const extra = wide ? ZIP64_LOCAL_EXTRA_LEN + 4 : 0;
  return record(LOCAL_LEN + name.length + extra, (view) => {
    view.setUint32(0, LOCAL, true);
    view.setUint16(4, wide ? VERSION_ZIP64 : VERSION, true);
    view.setUint16(6, UTF8_NAMES, true);
    view.setUint16(8, DEFLATED, true);
    view.setUint16(12, DOS_1980_01_01, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, wide ? MAX32 : compressedSize, true);
    view.setUint32(22, wide ? MAX32 : size, true);
    view.setUint16(26, name.length, true);
    view.setUint16(28, extra, true);
    new Uint8Array(view.buffer).set(name, LOCAL_LEN);
    if (wide) {
      const at = LOCAL_LEN + name.length;
      view.setUint16(at, ZIP64_EXTRA, true);
      view.setUint16(at + 2, ZIP64_LOCAL_EXTRA_LEN, true);
      view.setBigUint64(at + 4, BigInt(size), true);
      view.setBigUint64(at + 12, BigInt(compressedSize), true);
    }
  });
}

function centralHeader({ name, crc, size, compressedSize, wide, offset }: Sized & { offset: number }): Bytes {
  const extra = wide ? ZIP64_CENTRAL_EXTRA_LEN + 4 : 0;
  return record(CENTRAL_LEN + name.length + extra, (view) => {
    view.setUint32(0, CENTRAL, true);
    view.setUint16(4, wide ? VERSION_ZIP64 : VERSION, true);
    view.setUint16(6, wide ? VERSION_ZIP64 : VERSION, true);
    view.setUint16(8, UTF8_NAMES, true);
    view.setUint16(10, DEFLATED, true);
    view.setUint16(14, DOS_1980_01_01, true);
    view.setUint32(16, crc, true);
    view.setUint32(20, wide ? MAX32 : compressedSize, true);
    view.setUint32(24, wide ? MAX32 : size, true);
    view.setUint16(28, name.length, true);
    view.setUint16(30, extra, true);
    view.setUint32(42, wide ? MAX32 : offset, true);
    new Uint8Array(view.buffer).set(name, CENTRAL_LEN);
    if (wide) {
      const at = CENTRAL_LEN + name.length;
      view.setUint16(at, ZIP64_EXTRA, true);
      view.setUint16(at + 2, ZIP64_CENTRAL_EXTRA_LEN, true);
      view.setBigUint64(at + 4, BigInt(size), true);
      view.setBigUint64(at + 12, BigInt(compressedSize), true);
      view.setBigUint64(at + 20, BigInt(offset), true);
    }
  });
}

function end64(count: number, directorySize: number, directoryOffset: number): Bytes {
  return record(END64_LEN, (view) => {
    view.setUint32(0, END64, true);
    view.setBigUint64(4, BigInt(END64_LEN - 12), true);
    view.setUint16(12, VERSION_ZIP64, true);
    view.setUint16(14, VERSION_ZIP64, true);
    view.setBigUint64(24, BigInt(count), true);
    view.setBigUint64(32, BigInt(count), true);
    view.setBigUint64(40, BigInt(directorySize), true);
    view.setBigUint64(48, BigInt(directoryOffset), true);
  });
}

function locator64(end64Offset: number): Bytes {
  return record(LOCATOR64_LEN, (view) => {
    view.setUint32(0, LOCATOR64, true);
    view.setBigUint64(8, BigInt(end64Offset), true);
    view.setUint32(16, 1, true);
  });
}

function endRecord(count: number, directorySize: number, directoryOffset: number, wide: boolean): Bytes {
  return record(END_LEN, (view) => {
    view.setUint32(0, END, true);
    view.setUint16(8, wide ? MAX16 : count, true);
    view.setUint16(10, wide ? MAX16 : count, true);
    view.setUint32(12, wide ? MAX32 : directorySize, true);
    view.setUint32(16, wide ? MAX32 : directoryOffset, true);
  });
}

function record(length: number, fill: (view: DataView) => void): Bytes {
  const bytes = new Uint8Array(length);
  fill(new DataView(bytes.buffer));
  return bytes;
}

async function bytesOf(blob: Blob, start: number, end: number): Promise<Bytes> {
  return new Uint8Array(await blob.slice(start, end).arrayBuffer());
}

function u16(bytes: Uint8Array, at: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(at, true);
}

function u32(bytes: Uint8Array, at: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(at, true);
}

function u64(bytes: Uint8Array, at: number): number {
  return Number(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getBigUint64(at, true));
}
