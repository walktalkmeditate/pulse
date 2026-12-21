import type { Bell, BellMode } from './bell';
import type { SitChoices } from './choices';
import type { Clock } from './clock';
import { el } from './dom';
import type { Journals } from './journal';
import { type Locks, sitLock } from './locks';
import { paintStrokes } from './painter';
import { sitHref } from './routes';
import { metaLine } from './sit';
import { noteScreen, playReveal, simulatedEnd } from './sit-end';
import { type ScreenDeps, sitScreen, sizedContext } from './sit-screen';
import { Sit } from './sitting';
import type { Strap } from './strap';
import { PAPER } from './theme';
import type { ReadSit, RevealFrame, Seal, SitSetup } from './types';
import { PULSE_VERSION } from './version';
import { liveSit } from './wasm';

export const RECORDED_BY = `pulse ${PULSE_VERSION} (web)`;

/** Fullscreen and a screen wake lock, held from Begin until the reveal ends. */
export interface ScreenControl {
  hold(): void;
  release(): void;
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
  drawer(ink: string): ScreenDeps['draw'];
  revealPainter(canvas: HTMLCanvasElement, ink: string): (frame: RevealFrame) => void;
  ink(practice: string): string;
  readSession(session: string): ReadSit;
  sealSvg(seal: Seal): string;
  savePng(seal: Seal): void;
  saveSession(session: string, name: string): void;
  goTo(hash: string): void;
  newId(): string;
  reduced: boolean;
  touch: boolean;
  log(message: string): void;
}

/**
 * A sit from a connected strap to its keeping: the sit screen, the reveal,
 * the note, then the new sit's own page. A recorded sit holds its lock and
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
  const ink = deps.ink(choices.practice);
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
    draw: deps.drawer(ink),
    begin: () => {
      bell.unlock();
      deps.screen.hold();
      sit.enter();
    },
    stop: () => sit.quit(),
  });
  deps.show(view.element);
  try {
    await sit.start();
  } catch (err) {
    view.destroy();
    strap.close();
    sit.release();
    release();
    throw err;
  }
  const end = await sit.ended;
  view.destroy();
  if (end.kind === 'stopped') {
    release();
    deps.screen.release();
    sit.release();
    deps.goTo('#/begin');
    return;
  }

  const read = deps.readSession(sit.session(null));
  const canvas = view.element.querySelector('canvas');
  const paint = canvas ? deps.revealPainter(canvas, ink) : () => {};
  await playReveal({ sit, seal: read.seal, clock: deps.clock, reduced: deps.reduced, frames: deps.frames, paint }, document);
  deps.screen.release();

  if (strap.simulated) {
    sit.release();
    deps.show(
      simulatedEnd(deps.sealSvg(read.seal), {
        png: () => deps.savePng(read.seal),
        again: () => deps.goTo('#/begin'),
        home: () => deps.goTo('#/'),
      }),
    );
    return;
  }

  const caption = metaLine(read.summary.startedAt, read.summary.practice, read.summary.durationSecs);
  await new Promise<void>((resolve) => {
    const note = noteScreen(deps.sealSvg(read.seal), caption, async (written) => {
      const session = sit.session(written);
      sit.release();
      try {
        const kept = await deps.keep(session);
        await sit.journalKept();
        await deps.journals.remove(id);
        release();
        deps.goTo(kept ? sitHref(kept) : '#/');
      } catch (err) {
        deps.saveSession(session, read.name);
        const whole = await sit.journalKept();
        if (!whole) await deps.journals.remove(id).catch((gone: unknown) => deps.log(`couldn’t let the journal go: ${gone}`));
        release();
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
    { class: 'home' },
    el('p', { class: 'notice' }, `This browser couldn’t keep the sit (${reason}). It was downloaded as ${name}${then}`),
    el('a', { class: 'back', href: '#/' }, '← all sits'),
  );
}

/** Draws reveal frames on the sit screen's canvas, a darkroom print developing as it goes. */
export function canvasRevealPainter(canvas: HTMLCanvasElement, ink: string): (frame: RevealFrame) => void {
  return (frame) => {
    const context = sizedContext(canvas);
    if (context) paintStrokes(context, frame.strokes, { ink, paper: PAPER.dark, develop: frame.develop });
  };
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
