import type { Bell, BellMode } from './bell';
import type { SitChoices } from './choices';
import type { Clock } from './clock';
import { el } from './dom';
import type { Journals } from './journal';
import type { Place } from './lake/camera';
import type { SitPicture } from './lake/sit-on-water';
import { type Locks, sitLock } from './locks';
import { metaLine } from './sit';
import { noteScreen, playReveal, simulatedEnd } from './sit-end';
import { type ScreenDeps, sitScreen } from './sit-screen';
import { Sit } from './sitting';
import type { Strap } from './strap';
import type { ReadSit, RevealFrame, Seal, SitSetup } from './types';
import { PULSE_VERSION } from './version';
import { liveSit } from './wasm';

const TILT_SECS = 3;

export const RECORDED_BY = `pulse ${PULSE_VERSION} (web)`;

/** Fullscreen and a screen wake lock, held from Begin until the reveal ends. */
export interface ScreenControl {
  hold(): void;
  release(): void;
}

/** The lake a sit happens on. A sit tells it what to show and never waits for it. */
export interface SitLake {
  go(place: Place, secs: number): Promise<void>;
  /** Shows a moment of the sit; null lets its seal fade into the water. */
  show(picture: SitPicture | null): void;
  beat(): void;
  /** The sit just kept under this name joins the others on the water, its seal leaving the stone. */
  join(file: string): void;
}

export interface FlowDeps {
  /** Puts `element` on the page in place of what is there. */
  show(element: HTMLElement): void;
  clock: Clock;
  /** Keeps a session in this browser; its name, or nothing when it was already kept. */
  keep(session: string): Promise<string | null>;
  journals: Journals;
  locks: Locks;
  screen: ScreenControl;
  bell(mode: BellMode): Bell;
  frames: ScreenDeps['frames'];
  lake: SitLake;
  readSession(session: string): ReadSit;
  savePng(seal: Seal): void;
  saveSession(session: string, name: string): void;
  goTo(hash: string): void;
  newId(): string;
  reduced: boolean;
  touch: boolean;
  log(message: string): void;
}

/**
 * A sit from a connected strap to its keeping: the sit, the reveal and the
 * note, all on the lake, which the new seal then joins. A recorded sit holds its lock and
 * keeps its journal until it is kept; if the browser won't keep it, it is
 * downloaded and its journal stays to recover. A simulated sit keeps nothing.
 * A strap that won't start sending lets everything go, and its problem is thrown.
 */
export async function runSit(strap: Strap, choices: SitChoices, deps: FlowDeps): Promise<void> {
  const id = deps.newId();
  const setup: SitSetup = {
    id,
    practice: choices.practice,
    minutes: choices.minutes,
    scene: choices.scene,
    hasPmd: strap.hasPmd,
    recordedBy: RECORDED_BY,
    deviceName: strap.name,
    firmware: strap.firmware,
  };
  const release = strap.simulated ? () => {} : await deps.locks.hold(sitLock(id));
  const bell = deps.bell(choices.bell);
  const { lake } = deps;
  const { practice } = choices;
  const sit = new Sit({
    core: liveSit(setup),
    strap,
    clock: deps.clock,
    journal: strap.simulated ? null : deps.journals.writer(id),
    bell: () => bell.ring(),
    log: deps.log,
  });
  const view = sitScreen({
    sit,
    clock: deps.clock,
    about: { practice: choices.practice, minutes: choices.minutes, simulated: strap.simulated, touch: deps.touch },
    scene: choices.scene,
    reduced: deps.reduced,
    frames: deps.frames,
    draw: (strokes, glow) => lake.show({ practice, strokes, develop: null, glow }),
    beat: () => lake.beat(),
    begin: () => {
      bell.unlock();
      deps.screen.hold();
      sit.enter();
      void lake.go('sit', TILT_SECS);
    },
    stop: () => sit.quit(),
  });
  deps.show(view.element);
  try {
    await sit.start();
  } catch (err) {
    view.destroy();
    lake.show(null);
    strap.close();
    sit.release();
    release();
    throw err;
  }
  const end = await sit.ended;
  view.destroy();
  if (end.kind === 'stopped') {
    lake.show(null);
    release();
    deps.screen.release();
    sit.release();
    deps.goTo('#/begin');
    return;
  }

  const read = deps.readSession(sit.session(null));
  const paint = ({ strokes, develop }: RevealFrame) => lake.show({ practice, strokes, develop, glow: null });
  void lake.go('note', TILT_SECS);
  await playReveal({ sit, seal: read.seal, clock: deps.clock, reduced: deps.reduced, frames: deps.frames, paint }, document);
  deps.screen.release();

  if (strap.simulated) {
    sit.release();
    const leave = (hash: string) => () => {
      lake.show(null);
      deps.goTo(hash);
    };
    deps.show(simulatedEnd({ png: () => deps.savePng(read.seal), again: leave('#/begin'), home: leave('#/') }));
    return;
  }

  const caption = metaLine(read.summary.startedAt, read.summary.practice, read.summary.durationSecs);
  await new Promise<void>((resolve) => {
    const note = noteScreen(caption, async (written) => {
      const session = sit.session(written);
      sit.release();
      try {
        const kept = await deps.keep(session);
        await sit.journalKept();
        await deps.journals.remove(id);
        release();
        if (kept) lake.join(kept);
        else lake.show(null);
        deps.goTo('#/');
      } catch (err) {
        deps.saveSession(session, read.name);
        const whole = await sit.journalKept();
        if (!whole) await deps.journals.remove(id).catch((gone: unknown) => deps.log(`couldn’t let the journal go: ${gone}`));
        release();
        lake.show(null);
        void lake.go('choose', TILT_SECS);
        deps.show(couldntKeep(err, read.name, whole));
      }
      resolve();
    }, deps.touch);
    deps.show(note);
    note.querySelector('input')?.focus();
  });
}

/**
 * Says where a sit the browser wouldn't keep went: downloaded, and offered
 * again from its journal when the journal holds all of it; when it doesn't,
 * the partial journal has gone, so it can't come back as a shorter copy.
 */
function couldntKeep(err: unknown, name: string, journaled: boolean): HTMLElement {
  const reason = err instanceof Error || err instanceof DOMException ? err.message : String(err);
  const then = journaled ? `, and will be offered again on your next visit.` : `; import that file to keep it.`;
  return el(
    'div',
    { class: 'choosing' },
    el('p', { class: 'notice' }, `This browser couldn’t keep the sit (${reason}). It was downloaded as ${name}${then}`),
    el('a', { class: 'back', href: '#/' }, '← all sits'),
  );
}

/**
 * The browser's fullscreen and one wake lock, the lock taken again whenever
 * the page shows again; a lock that arrives once the screen is let go is let go too.
 */
export function browserScreen(doc: Document, nav: Navigator): ScreenControl {
  let wanted = false;
  let lock: WakeLockSentinel | null = null;
  const take = async () => {
    let taken: WakeLockSentinel | null = null;
    try {
      taken = (await nav.wakeLock?.request('screen')) ?? null;
    } catch {
      return;
    }
    if (wanted) lock = taken;
    else void taken?.release().catch(() => undefined);
  };
  const shown = () => {
    if (wanted && doc.visibilityState === 'visible') void take();
  };
  return {
    hold() {
      if (wanted) return;
      wanted = true;
      doc.addEventListener('visibilitychange', shown);
      void doc.documentElement.requestFullscreen?.().catch(() => undefined);
      void take();
    },
    release() {
      wanted = false;
      doc.removeEventListener('visibilitychange', shown);
      void lock?.release().catch(() => undefined);
      lock = null;
      if (doc.fullscreenElement) void doc.exitFullscreen().catch(() => undefined);
    },
  };
}
