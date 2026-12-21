/**
 * Time for a sit: a steady clock in seconds for the engine, the local time
 * written as the CLI writes it for the session file, and timers. Passed in,
 * so tests can step it.
 */
export interface Clock {
  /** Seconds on a steady clock. */
  now(): number;
  /** The local time, RFC 3339 to the second with its offset. */
  wall(): string;
  /** Runs `run` every `ms` until the returned function is called. */
  every(ms: number, run: () => void): () => void;
  /** Runs `run` once after `ms`, unless the returned function is called first. */
  after(ms: number, run: () => void): () => void;
}

export const browserClock: Clock = {
  now: () => performance.now() / 1000,
  wall: () => localTime(new Date()),
  every: (ms, run) => {
    const id = setInterval(run, ms);
    return () => clearInterval(id);
  },
  after: (ms, run) => {
    const id = setTimeout(run, ms);
    return () => clearTimeout(id);
  },
};

/** `date` as `2026-12-17T06:40:05+09:00`, at `offset` minutes east of UTC (this machine's by default). */
export function localTime(date: Date, offset = -date.getTimezoneOffset()): string {
  return written(date.getTime(), offset);
}

/** The time `secs` after `start`, in `start`'s own offset, as the CLI dates a recovered sit's end. */
export function later(start: string, secs: number): string {
  return written(Date.parse(start) + Math.round(secs * 1000), offsetOf(start));
}

function written(instant: number, offset: number): string {
  const shown = new Date(instant + offset * 60_000).toISOString().slice(0, 19);
  const sign = offset < 0 ? '-' : '+';
  const minutes = Math.abs(offset);
  return `${shown}${sign}${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

function offsetOf(time: string): number {
  const found = /([+-])(\d\d):(\d\d)$/.exec(time);
  if (!found) return 0;
  const minutes = Number(found[2]) * 60 + Number(found[3]);
  return found[1] === '-' ? -minutes : minutes;
}

function two(value: number): string {
  return String(value).padStart(2, '0');
}
