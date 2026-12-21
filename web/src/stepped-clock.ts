import { type Clock, later } from './clock';

const START = '2026-12-17T06:40:00+09:00';

interface Timer {
  at: number;
  every: number | null;
  run: () => void;
}

/**
 * A clock for tests, which moves only when stepped and runs the timers that
 * fall due as it goes, in time order. A stalled clock still moves but runs no
 * timers, as a browser may in a hidden tab.
 */
export class SteppedClock implements Clock {
  private ms = 0;
  private timers: Timer[] = [];
  private stalled = false;

  now(): number {
    return this.ms / 1000;
  }

  wall(): string {
    return later(START, this.now());
  }

  every(ms: number, run: () => void): () => void {
    return this.add(ms, ms, run);
  }

  after(ms: number, run: () => void): () => void {
    return this.add(ms, null, run);
  }

  /** Moves on by `secs`, running each timer that falls due on the way. */
  advance(secs: number): void {
    const end = this.ms + Math.round(secs * 1000);
    for (;;) {
      const due = this.stalled ? undefined : this.timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.ms = due.at;
      if (due.every === null) this.timers = this.timers.filter((timer) => timer !== due);
      else due.at += due.every;
      due.run();
    }
    this.ms = end;
  }

  stall(): void {
    this.stalled = true;
  }

  private add(ms: number, every: number | null, run: () => void): () => void {
    const timer = { at: this.ms + ms, every, run };
    this.timers.push(timer);
    return () => {
      this.timers = this.timers.filter((other) => other !== timer);
    };
  }
}
