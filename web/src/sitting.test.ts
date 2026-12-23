import { IDBFactory } from 'fake-indexeddb';
import { beforeAll, describe, expect, it } from 'vitest';
import { Journals } from './journal';
import { PLAYED_SETUP } from './played-sit';
import { loadRealCore } from './real-core';
import { Sit, type SitEnd } from './sitting';
import { SteppedClock } from './stepped-clock';
import { type PacketKind, type Strap, type StrapEvents, simulatedStrap } from './strap';
import { type SimCore, liveSit, simulator } from './wasm';

/** A strap whose packets the test sends, as Bluetooth sends them whatever the page's timers do. */
class HandStrap implements Strap {
  readonly name = 'Polar H10 A1B2C3D4';
  readonly firmware = '3.1.1';
  readonly hasPmd = true;
  readonly simulated = false;
  closed = false;
  picks = 0;
  /** Asked for when the strap is gone for good; a strap that can't be picked again has none. */
  readonly pickAgain?: () => Promise<'back' | 'closed' | 'failed'>;
  private events: StrapEvents | null = null;
  constructor(
    private readonly sim: SimCore,
    pickable = true,
  ) {
    if (pickable) {
      this.pickAgain = async () => {
        this.picks += 1;
        return 'back' as const;
      };
    }
  }
  async start(events: StrapEvents): Promise<void> {
    this.events = events;
  }
  async send(command: Uint8Array): Promise<void> {
    const answer = this.sim.answer(command);
    queueMicrotask(() => this.events?.packet('pmdControl', answer));
  }
  close(): void {
    this.closed = true;
  }
  sendDue(until: number): void {
    for (const packet of this.sim.advance(until)) this.events?.packet(packet.kind as PacketKind, new Uint8Array(packet.bytes));
  }
  drop(): void {
    this.events?.disconnected();
  }
  back(): void {
    this.events?.reconnected();
  }
}

interface Running {
  sit: Sit;
  clock: SteppedClock;
  bells: string[];
  journals: Journals;
  end: SitEnd | null;
}

async function running(strapFor: (clock: SteppedClock) => Strap, minutes: number | null = 1): Promise<Running> {
  const clock = new SteppedClock();
  const journals = await Journals.open(new IDBFactory());
  const bells: string[] = [];
  const setup = { ...PLAYED_SETUP, minutes };
  const sit = new Sit({
    core: liveSit(setup),
    strap: strapFor(clock),
    clock,
    journal: journals.writer(setup.id),
    bell: (strike) => void bells.push(strike),
    log: () => {},
  });
  const run: Running = { sit, clock, bells, journals, end: null };
  void sit.ended.then((end) => {
    run.end = end;
  });
  await sit.start();
  return run;
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

/** Steps the clock by `step` until `until` holds or `secs` pass, letting answers arrive between steps. */
async function stepUntil(run: Running, until: () => boolean, secs: number, step = 0.05): Promise<void> {
  for (let gone = 0; gone < secs && !until(); gone += step) {
    run.clock.advance(step);
    await settle();
  }
}

async function arrived(run: Running): Promise<void> {
  await stepUntil(run, () => run.sit.phase().phase === 'arrival', 15);
  expect(run.sit.phase().phase).toBe('arrival');
}

beforeAll(loadRealCore);

describe('a sit', () => {
  it('runs from listening to its closing bell, and its session is the sit the strap sent', async () => {
    // #given
    const run = await running((clock) => simulatedStrap(simulator(7), clock));
    await arrived(run);
    // #when
    run.sit.enter();
    await stepUntil(run, () => run.end !== null, 70);
    // #then
    expect(run.end).toEqual({ kind: 'ended', early: false, endedAt: expect.stringMatching(/^2026-12-17T06:41:/) });
    const session = JSON.parse(run.sit.session('rain'));
    expect([session.practice, session.note, session.recordedBy, session.streams.heartRate.length > 50]).toEqual([
      'zazen',
      'rain',
      'pulse 0.1.0 (web)',
      true,
    ]);
    expect(run.bells).toEqual(['opening', 'closing']);
  });

  it('keeps its journal as it goes, so a sit cut short can come back', async () => {
    // #given
    const run = await running((clock) => simulatedStrap(simulator(7), clock), null);
    await arrived(run);
    run.sit.enter();
    // #when
    await stepUntil(run, () => false, 5);
    await new Promise((resolve) => setTimeout(resolve, 50));
    // #then
    const kept = (await run.journals.text(PLAYED_SETUP.id)).split('\n');
    expect([JSON.parse(kept[0] ?? '{}').practice, kept.length > 5]).toEqual(['zazen', true]);
  });

  it('ends early when asked, and its session says so', async () => {
    // #given
    const run = await running((clock) => simulatedStrap(simulator(7), clock), null);
    await arrived(run);
    run.sit.enter();
    await stepUntil(run, () => false, 10);
    // #when
    run.sit.quit();
    await settle();
    // #then
    expect(run.end).toEqual({ kind: 'ended', early: true, endedAt: expect.any(String) });
    const kinds = JSON.parse(run.sit.session(null)).events.map((event: { type: string }) => event.type);
    expect(kinds).toContain('ended-early');
  });

  it('stops without a session when quit before it begins', async () => {
    // #given
    const run = await running((clock) => simulatedStrap(simulator(7), clock));
    await stepUntil(run, () => false, 2);
    // #when
    run.sit.quit();
    await settle();
    // #then
    expect(run.end).toEqual({ kind: 'stopped' });
  });

  it('keeps time on the strap’s packets when the browser stalls its timers, so the closing bell isn’t late', async () => {
    // #given
    const sim = simulator(7);
    const strap = new HandStrap(sim);
    const run = await running(() => strap);
    for (let i = 0; i < 300 && run.sit.phase().phase !== 'arrival'; i += 1) {
      run.clock.advance(0.05);
      strap.sendDue(run.clock.now());
      await settle();
    }
    run.sit.enter();
    const began = run.clock.now();
    run.clock.stall();
    // #when
    for (let i = 0; i < 700 && run.end === null; i += 1) {
      run.clock.advance(0.1);
      strap.sendDue(run.clock.now());
      await settle();
    }
    // #then
    expect(run.end?.kind).toBe('ended');
    expect(Math.abs(run.clock.now() - began - 60)).toBeLessThan(1.5);
    expect(strap.closed).toBe(true);
  });

  it('records a drop and a return, and carries on', async () => {
    // #given
    const sim = simulator(7);
    const strap = new HandStrap(sim);
    const run = await running(() => strap, null);
    for (let i = 0; i < 300 && run.sit.phase().phase !== 'arrival'; i += 1) {
      run.clock.advance(0.05);
      strap.sendDue(run.clock.now());
      await settle();
    }
    run.sit.enter();
    // #when
    run.clock.advance(5);
    strap.drop();
    run.clock.advance(5);
    strap.back();
    await settle();
    run.sit.quit();
    await settle();
    // #then
    const kinds = JSON.parse(run.sit.session(null)).events.map((event: { type: string }) => event.type);
    expect(kinds).toEqual(expect.arrayContaining(['disconnected', 'reconnected']));
  });

  it('says how long the strap has been gone, and nothing once it’s back', async () => {
    // #given
    const strap = new HandStrap(simulator(7));
    const run = await running(() => strap, null);
    // #when
    strap.drop();
    run.clock.advance(12);
    const gone = run.sit.lostStrap();
    strap.back();
    // #then
    expect([gone, run.sit.lostStrap()]).toEqual([12, null]);
  });

  it('opens the strap’s picker at once when asked, as the browser allows only during the click or key', async () => {
    // #given
    const strap = new HandStrap(simulator(7));
    const run = await running(() => strap, null);
    strap.drop();
    // #when
    run.sit.pickStrap();
    // #then
    expect(strap.picks).toBe(1);
  });

  it('says nothing of a gone strap that can’t be picked again', async () => {
    // #given
    const strap = new HandStrap(simulator(7), false);
    const run = await running(() => strap, null);
    // #when
    strap.drop();
    run.clock.advance(60);
    // #then
    expect(run.sit.lostStrap()).toBeNull();
  });
});
