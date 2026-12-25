// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb';
import { beforeAll, describe, expect, it } from 'vitest';
import { Bell } from './bell';
import { StrapProblem } from './bluetooth';
import { BrowserStore } from './browser-store';
import type { SitChoices } from './choices';
import { Journals } from './journal';
import { type Locks, sitLock } from './locks';
import { loadRealCore } from './real-core';
import { journalsWithRoom, type Room } from './roomy-journals';
import { browserScreen, type FlowDeps, runSit } from './sit-flow';
import { SteppedClock } from './stepped-clock';
import { simulatedStrap, type Strap } from './strap';
import { analysisVersion, readSit, simulator } from './wasm';

const CHOICES: SitChoices = { practice: 'zazen', minutes: 1, scene: 'corona', bell: 'bowl', practices: [] };

function locks(): Locks & { now: Set<string> } {
  const now = new Set<string>();
  return {
    now,
    hold: async (name) => {
      now.add(name);
      return () => now.delete(name);
    },
    held: async () => new Set(now),
  };
}

/** The simulator behind a strap that says it is real, so its sit is journaled and kept. */
function recordedStrap(clock: SteppedClock): Strap {
  return { ...simulatedStrap(simulator(7), clock), simulated: false };
}

async function flow(keepFails = false, room: Room | null = null) {
  const factory = new IDBFactory();
  const store = await BrowserStore.open(factory, { readSit, analysisVersion });
  const journals = room ? await journalsWithRoom(factory, room) : await Journals.open(factory);
  const clock = new SteppedClock();
  const held = locks();
  const went: string[] = [];
  const screen: string[] = [];
  const saved: string[] = [];
  const lake = { places: [] as string[], joined: [] as string[], beats: 0, shown: false };
  const deps: FlowDeps = {
    show: (element) => document.body.replaceChildren(element),
    clock,
    keep: async (session) => {
      if (keepFails) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      return store.keepSit(session);
    },
    journals,
    locks: held,
    screen: { hold: () => void screen.push('hold'), release: () => void screen.push('release') },
    bell: (mode) => new Bell(() => null, mode),
    frames: (draw) => clock.every(33, draw),
    lake: {
      go: (place) => {
        lake.places.push(place);
        return new Promise(() => {});
      },
      show: (picture) => {
        lake.shown = picture !== null;
      },
      beat: () => void (lake.beats += 1),
      join: (file) => void lake.joined.push(file),
    },
    readSession: (session) => readSit(new TextEncoder().encode(session)),
    savePng: () => void saved.push('png'),
    saveSession: (_session, name) => void saved.push(name),
    goTo: (hash) => void went.push(hash),
    newId: () => 'flow-sit',
    reduced: false,
    touch: false,
    log: () => {},
  };
  return { deps, store, journals, clock, held, went, screen, saved, lake };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

async function step(clock: SteppedClock, secs: number, until: () => boolean = () => false): Promise<void> {
  for (let gone = 0; gone < secs && !until(); gone += 0.05) {
    clock.advance(0.05);
    await settle();
  }
}

function click(label: string): void {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent === label);
  if (!button) throw new Error(`no ${label} in ${document.body.textContent}`);
  button.click();
}

function writeNote(note: string): void {
  const field = document.querySelector('input');
  if (!field) throw new Error('no note field');
  field.value = note;
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
}

async function landed(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

beforeAll(loadRealCore);

describe('a sit from strap to keeping', () => {
  it('keeps a recorded sit with its note, lets its journal go, and brings it home to the lake', async () => {
    // #given
    const { deps, store, journals, clock, held, went, screen, lake } = await flow();
    void runSit(recordedStrap(clock), CHOICES, deps);
    await step(clock, 15, () => document.body.textContent?.includes('Begin') ?? false);
    click('Begin');
    const whileSitting = await held.held();
    // #when
    await step(clock, 75, () => document.querySelector('input') !== null);
    writeNote('rain');
    await landed();
    // #then
    const [kept] = (await store.list()).sits;
    expect([whileSitting.has(sitLock('flow-sit')), held.now.size]).toEqual([true, 0]);
    expect(kept?.seal.caption.note).toBe('rain');
    expect([went, screen, await journals.ids()]).toEqual([['#/'], ['hold', 'release'], []]);
    expect([lake.joined, lake.shown]).toEqual([[kept?.file], true]);
  });

  it('goes down to the stone at Begin and rises for the note, and never waits for the lake to arrive', async () => {
    // #given
    const { deps, clock, lake } = await flow();
    void runSit(recordedStrap(clock), CHOICES, deps);
    await step(clock, 15, () => document.body.textContent?.includes('Begin') ?? false);
    const before = [...lake.places];
    // #when
    click('Begin');
    const begun = [...lake.places];
    await step(clock, 75, () => document.querySelector('input') !== null);
    // #then
    expect([before, begun, lake.places]).toEqual([[], ['sit'], ['sit', 'note']]);
    expect(lake.shown).toBe(true);
    expect(lake.beats).toBeGreaterThan(50);
  });

  it('takes its picture off the water when stopped, and never joins a sit that didn’t happen', async () => {
    // #given
    const { deps, clock, lake } = await flow();
    void runSit(recordedStrap(clock), CHOICES, deps);
    await step(clock, 2);
    const shown = lake.shown;
    // #when
    click('Stop');
    await settle();
    // #then
    expect([shown, lake.shown, lake.joined]).toEqual([true, false, []]);
  });

  it('plays a simulated sit through its reveal and keeps nothing', async () => {
    // #given
    const { deps, store, journals, clock, saved, held, lake } = await flow();
    void runSit(simulatedStrap(simulator(7), clock), CHOICES, deps);
    await step(clock, 15, () => document.body.textContent?.includes('Begin') ?? false);
    click('Begin');
    // #when
    await step(clock, 75, () => document.body.textContent?.includes('isn’t kept') ?? false);
    click('seal as PNG');
    await landed();
    // #then
    expect(document.body.textContent).toContain('This was a simulated sit; it isn’t kept.');
    expect([(await store.list()).sits, await journals.ids(), saved, held.now.size]).toEqual([[], [], ['png'], 0]);
    expect(lake.joined).toEqual([]);
  });

  it('goes back to all sits from the end of a simulated sit, its seal gone from the water', async () => {
    // #given
    const { deps, clock, went, lake } = await flow();
    void runSit(simulatedStrap(simulator(7), clock), CHOICES, deps);
    await step(clock, 15, () => document.body.textContent?.includes('Begin') ?? false);
    click('Begin');
    await step(clock, 75, () => document.body.textContent?.includes('isn’t kept') ?? false);
    // #when
    click('← all sits');
    // #then
    expect([went, lake.shown]).toEqual([['#/'], false]);
  });

  it('goes back to Begin a sit when stopped before it begins', async () => {
    // #given
    const { deps, clock, went, held } = await flow();
    void runSit(recordedStrap(clock), CHOICES, deps);
    await step(clock, 2);
    // #when
    click('Stop');
    await settle();
    // #then
    expect([went, held.now.size]).toEqual([['#/begin'], 0]);
  });

  it('says to import the downloaded sit when the browser could keep neither it nor all its journal', async () => {
    // #given
    const { deps, journals, clock, saved } = await flow(true, { left: 1 });
    void runSit(recordedStrap(clock), CHOICES, deps);
    await step(clock, 15, () => document.body.textContent?.includes('Begin') ?? false);
    click('Begin');
    await step(clock, 75, () => document.querySelector('input') !== null);
    // #when
    writeNote('');
    await landed();
    // #then
    expect(saved).toEqual([expect.stringMatching(/^2026-12-17_0640_zazen\.pulse\.json$/)]);
    expect(await journals.ids()).toEqual([]);
    expect(document.body.textContent).toContain('; import that file to keep it.');
  });

  it('lets the strap, the lock and the screen go when the strap won’t start, and says why', async () => {
    // #given
    const { deps, clock, held } = await flow();
    const strap = recordedStrap(clock);
    let closed = false;
    const refusing: Strap = {
      ...strap,
      start: async () => {
        throw new StrapProblem('Couldn’t connect to Polar H10 A1B2C3D4 (GATT operation failed for unknown reason.).');
      },
      close: () => {
        closed = true;
        strap.close();
      },
    };
    // #when
    const said = await runSit(refusing, CHOICES, deps).then(
      () => 'it ran',
      (err: Error) => err.message,
    );
    clock.advance(1);
    // #then
    expect([said, held.now.size, closed]).toEqual([
      'Couldn’t connect to Polar H10 A1B2C3D4 (GATT operation failed for unknown reason.).',
      0,
      true,
    ]);
  });

  it('downloads a sit the browser won’t keep, and keeps its journal to recover', async () => {
    // #given
    const { deps, journals, clock, saved } = await flow(true);
    void runSit(recordedStrap(clock), CHOICES, deps);
    await step(clock, 15, () => document.body.textContent?.includes('Begin') ?? false);
    click('Begin');
    await step(clock, 75, () => document.querySelector('input') !== null);
    // #when
    writeNote('');
    await landed();
    // #then
    expect(saved).toEqual([expect.stringMatching(/^2026-12-17_0640_zazen\.pulse\.json$/)]);
    expect(await journals.ids()).toEqual(['flow-sit']);
    expect(document.body.textContent).toContain('It was downloaded as');
  });
});

/**
 * A page and navigator that note what is taken and let go; with `late`, each
 * wake lock is held back until `arrive` is called.
 */
function screenPage(late = false) {
  const taken: string[] = [];
  const waiting: (() => void)[] = [];
  let visibility = 'visible';
  let fullscreen: object | null = null;
  const page = Object.assign(new EventTarget(), {
    documentElement: {
      requestFullscreen: async () => {
        taken.push('fullscreen');
        fullscreen = {};
      },
    },
    exitFullscreen: async () => {
      taken.push('fullscreen ends');
      fullscreen = null;
    },
  });
  Object.defineProperty(page, 'visibilityState', { get: () => visibility });
  Object.defineProperty(page, 'fullscreenElement', { get: () => fullscreen });
  const lock = { release: async () => void taken.push('wake lock ends') };
  const nav = {
    wakeLock: {
      request: () => {
        taken.push('wake lock');
        return late ? new Promise((resolve) => waiting.push(() => resolve(lock))) : Promise.resolve(lock);
      },
    },
  };
  const shown = (state: string) => {
    visibility = state;
    page.dispatchEvent(new Event('visibilitychange'));
  };
  const arrive = () => {
    for (const resolve of waiting.splice(0)) resolve();
  };
  return { screen: browserScreen(page as unknown as Document, nav as unknown as Navigator), taken, shown, arrive };
}

describe('the screen during a sit', () => {
  it('takes the wake lock again whenever the page shows again, and lets it and fullscreen go at the end', async () => {
    // #given
    const { screen, taken, shown } = screenPage();
    // #when
    screen.hold();
    await settle();
    shown('hidden');
    shown('visible');
    await settle();
    screen.release();
    shown('hidden');
    shown('visible');
    await settle();
    // #then
    expect(taken).toEqual(['fullscreen', 'wake lock', 'wake lock', 'wake lock ends', 'fullscreen ends']);
  });

  it('holds one wake lock however often it is asked to, so the one let go at the end is the only one', async () => {
    // #given
    const { screen, taken } = screenPage();
    // #when
    screen.hold();
    screen.hold();
    await settle();
    screen.release();
    await settle();
    // #then
    expect(taken).toEqual(['fullscreen', 'wake lock', 'wake lock ends', 'fullscreen ends']);
  });

  it('lets go of a wake lock that arrives after the sit has let the screen go', async () => {
    // #given
    const { screen, taken, arrive } = screenPage(true);
    // #when
    screen.hold();
    await settle();
    screen.release();
    arrive();
    await settle();
    // #then
    expect(taken).toEqual(['fullscreen', 'wake lock', 'fullscreen ends', 'wake lock ends']);
  });
});
