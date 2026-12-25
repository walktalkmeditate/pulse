import type { Core } from './shelf';
import type { ReadSit } from './types';

/**
 * A stand-in for pulse's core in tests: a "session" is any JSON with an id,
 * a start and a practice, read without analysis, as real sessions are too.
 */
export class FakeCore implements Core {
  version = 1;
  reads = 0;
  unreadable = new Set<string>();

  readSit(bytes: Uint8Array): ReadSit {
    this.reads += 1;
    let parsed: { id?: string; startedAt?: string; practice?: string; version?: number };
    try {
      parsed = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new Error('couldn’t read the session');
    }
    const { id, startedAt = '', practice = '', version = 1 } = parsed;
    if (version > 1) throw new Error('made by a newer pulse; update to open it');
    if (!id || this.unreadable.has(id)) throw new Error('not a pulse session file');
    const name = `${startedAt.slice(0, 10)}_${startedAt.slice(11, 13)}${startedAt.slice(14, 16)}_${practice}.pulse.json`;
    return {
      id,
      name,
      summary: {
        analysisVersion: this.version,
        startedAt,
        practice,
        durationSecs: 600,
        meanHeartRate: 'tooShort',
        settlingSecs: 'tooShort',
        breathRate: 'tooShort',
        rmssdMs: 'tooShort',
      },
      seal: {
        practice,
        caption: { minutes: 10, practice, startedAt, note: null },
        ringSecs: 300,
        startAngle: 0,
        weights: [],
        marks: [],
        settling: null,
        movements: [],
      },
      curve: [],
    };
  }

  analysisVersion(): number {
    return this.version;
  }
}

/** A "session" FakeCore reads: just enough to name, summarize and tell it apart. */
export function session(id: string, startedAt: string, practice = 'zazen', more: Record<string, unknown> = {}): string {
  return JSON.stringify({ id, startedAt, practice, note: 'rain on the roof — 雨', ...more });
}
