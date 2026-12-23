import type { Clock } from './clock';
import { FLUSH_EVERY_SECS, type JournalWriter } from './journal';
import type { Picked, Strap } from './strap';
import type { RevealFrame, Seal, SitAction, SitInput, SitPhase, Stroke } from './types';
import { assembleJournal, type SitCore } from './wasm';

/** The CLI's sit loop ticks every 50 ms; so does this one. */
const TICK_MS = 50;

export interface SitDeps {
  core: SitCore;
  strap: Strap;
  clock: Clock;
  /** Where the sit's journal is kept as it goes; none for a simulated sit. */
  journal: JournalWriter | null;
  bell: (strike: 'opening' | 'closing') => void;
  log: (message: string) => void;
}

/** How a sit finished: ended (on time or early) with a session to keep, or stopped before it began. */
export type SitEnd = { kind: 'ended'; early: boolean; endedAt: string } | { kind: 'stopped' };

/**
 * One sit, driven as the CLI drives its loop: the strap's packets, a tick
 * every 50 ms and the sitter's keys go into the core, and what the core asks
 * for is done. Every packet is followed by a tick, so a sit keeps time on the
 * strap's packets when the browser slows the page's timers.
 */
export class Sit {
  readonly ended: Promise<SitEnd>;
  private finish: (end: SitEnd) => void = () => {};
  private readonly lines: string[] = [];
  private stopTicking: () => void = () => {};
  private lastFlush = 0;
  private endedAt: string | null = null;
  private over = false;
  private journaled: Promise<void> = Promise.resolve();
  private goneSince: number | null = null;

  constructor(private readonly deps: SitDeps) {
    this.ended = new Promise((resolve) => {
      this.finish = resolve;
    });
  }

  async start(): Promise<void> {
    const { strap, clock } = this.deps;
    this.lastFlush = clock.now();
    await strap.start({
      packet: (kind, bytes) => {
        this.feed(kind, bytes);
        this.feed('tick');
      },
      disconnected: () => {
        this.goneSince ??= clock.now();
        this.feed('disconnected');
      },
      reconnected: () => {
        this.goneSince = null;
        this.feed('reconnected');
      },
    });
    this.stopTicking = clock.every(TICK_MS, () => this.feed('tick'));
  }

  phase(): SitPhase {
    return this.deps.core.phase();
  }

  elapsed(): number | null {
    return this.deps.core.elapsed(this.deps.clock.now());
  }

  glow(): number {
    return this.deps.core.glow();
  }

  frame(reduced: boolean): Stroke[] {
    return this.deps.core.frame(this.deps.clock.now(), reduced);
  }

  /** Begins the sit at arrival, or carries on when the strap didn't start every stream. */
  enter(): void {
    this.feed('enter');
  }

  /** Seconds since the strap dropped, while it's gone and can be picked again; null otherwise. */
  lostStrap(): number | null {
    if (this.goneSince === null || !this.deps.strap.pickAgain) return null;
    return this.deps.clock.now() - this.goneSince;
  }

  /** Opens the strap picker for a strap that's gone; call it on a click or a key, as the picker must be. */
  pickStrap(): Promise<Picked> {
    const picking = this.deps.strap.pickAgain?.();
    if (!picking) return Promise.resolve('closed');
    return picking.catch((err: unknown) => {
      this.deps.log(`couldn’t pick the strap again: ${String(err)}`);
      return 'failed';
    });
  }

  /** Ends the sit early, or stops it before it began. */
  quit(): void {
    this.feed('quit');
  }

  /** The finished sit as a session file, with `note`. */
  session(note: string | null): string {
    if (this.endedAt === null) throw new Error('the sit hasn’t ended');
    return assembleJournal(this.lines.join('\n'), this.endedAt, note);
  }

  revealSecs(reduced: boolean): number {
    return this.deps.core.revealSecs(reduced);
  }

  reveal(seal: Seal, t: number, reduced: boolean): RevealFrame {
    return this.deps.core.reveal(seal, t, reduced);
  }

  /**
   * Settles once the last journal flush has, as it must before the journal is
   * let go: whether every line is in the journal (always, for a sit without one).
   */
  async journalKept(): Promise<boolean> {
    await this.journaled;
    return this.deps.journal?.complete ?? true;
  }

  /** Frees the core once the page is done with the sit. */
  release(): void {
    this.deps.core.release();
  }

  private feed(input: SitInput, bytes?: Uint8Array): void {
    if (this.over) return;
    const { core, clock } = this.deps;
    for (const action of core.handle(clock.now(), clock.wall(), input, bytes)) this.act(action);
    if (this.over) return;
    if (core.phase().phase === 'done') {
      this.close({ kind: 'stopped' });
      return;
    }
    if (clock.now() - this.lastFlush >= FLUSH_EVERY_SECS) this.flush();
  }

  private act(action: SitAction): void {
    const { strap, journal, bell, log } = this.deps;
    switch (action.kind) {
      case 'send':
        strap.send(new Uint8Array(action.bytes)).catch((err: unknown) => log(`couldn’t send a command to the strap: ${err}`));
        break;
      case 'journal':
        this.lines.push(action.line);
        journal?.add(action.line);
        break;
      case 'bell':
        bell(action.strike);
        break;
      case 'ended':
        this.endedAt = action.endedAt;
        this.close({ kind: 'ended', early: action.early, endedAt: action.endedAt });
        break;
      case 'log':
        log(action.message);
        break;
    }
  }

  private flush(): void {
    const { journal, clock, log } = this.deps;
    this.lastFlush = clock.now();
    if (journal) this.journaled = journal.flush().catch((err: unknown) => log(`couldn’t keep the journal: ${err}`));
  }

  private close(end: SitEnd): void {
    this.over = true;
    this.stopTicking();
    this.flush();
    this.deps.strap.close();
    this.finish(end);
  }
}
