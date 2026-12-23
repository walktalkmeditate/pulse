import type { Clock } from './clock';
import { el } from './dom';
import { paintDot, paintStrokes, sceneSquare } from './painter';
import { type About, type Caption, type Choice, captionFor, clockText } from './sit-captions';
import { PAPER } from './theme';
import type { Picked } from './strap';
import type { SceneName, SitPhase, Stroke } from './types';

const CORNER_MS = 3000;
/** How long the strap has been gone before the screen offers to pick it again: until then it may come back by itself. */
const LOST_AFTER_SECS = 30;
const FRAME_MS = 1000 / 30;
const LABELS: Record<Choice, string> = { begin: 'Begin', continue: 'Continue', stop: 'Stop' };

/** What the screen needs of a sit. */
export interface ScreenSit {
  phase(): SitPhase;
  elapsed(): number | null;
  glow(): number;
  frame(reduced: boolean): Stroke[];
  enter(): void;
  quit(): void;
  /** Seconds the strap has been gone, while it can be picked again; null otherwise. */
  lostStrap(): number | null;
  /** Opens the strap picker; called on the click or key that asks for it. */
  pickStrap(): Promise<Picked>;
}

export interface ScreenDeps {
  sit: ScreenSit;
  clock: Clock;
  about: About;
  scene: SceneName;
  reduced: boolean;
  /** Calls `draw` for each frame to show, at up to 30 a second, until the returned function is called. */
  frames: (draw: () => void) => () => void;
  /** Draws the scene's strokes, and Darkroom's dot at `glow` when there is one. */
  draw: (canvas: HTMLCanvasElement, strokes: Stroke[], glow: number | null) => void;
  /** Begins the sit, on a click or a key: the bell, fullscreen and the wake lock, then the sit. */
  begin: () => void;
  stop: () => void;
}

/**
 * The screen during a sit: the scene fills it; before the sit, what the strap
 * is doing and Begin. While sitting, a key or a tap shows the time and "end
 * the sit" for three seconds, and ending takes that second step: "end the
 * sit", or Enter or q while it shows. Before the sit, q stops, as Stop does.
 * Once the strap has been gone 30 seconds, a line says so and offers to
 * reconnect, on a click or r; if the strap picked again won't connect, it says
 * so and offers to end the sit. Enter on a focused button is the button's own.
 * Esc is the browser's, to leave fullscreen.
 */
export function sitScreen(deps: ScreenDeps): { element: HTMLElement; destroy(): void } {
  const { sit, clock } = deps;
  const canvas = el('canvas', { class: 'sit-canvas', 'aria-hidden': 'true' });
  const captions = el('div', { class: 'sit-captions', role: 'status' });
  const time = el('span', {});
  const end = el('button', { class: 'link', type: 'button' }, 'end the sit');
  end.addEventListener('click', () => sit.quit());
  const corner = el('div', { class: 'sit-corner' }, time, ' · ', end);
  corner.hidden = true;
  let picking = false;
  let stuck = false;
  const pick = () => {
    if (picking || stuck) return;
    picking = true;
    sit
      .pickStrap()
      .then((answer) => {
        stuck = answer === 'failed';
      })
      .catch(() => {
        stuck = true;
      })
      .finally(() => {
        picking = false;
      });
  };
  const reconnect = el('button', { class: 'link', type: 'button' }, 'reconnect');
  reconnect.addEventListener('click', pick);
  const endIt = el('button', { class: 'link', type: 'button' }, 'end the sit');
  endIt.addEventListener('click', () => sit.quit());
  const lost = el('div', { class: 'sit-lost' });
  lost.hidden = true;
  let lostSaid = '';
  const sayLost = () => {
    const state = picking ? 'picking' : stuck ? 'stuck' : 'gone';
    if (state === lostSaid) return;
    lostSaid = state;
    if (state === 'picking') lost.replaceChildren('reconnecting to the strap…');
    else if (state === 'stuck') lost.replaceChildren('the strap won’t reconnect in this tab · ', endIt);
    else lost.replaceChildren('the strap is gone · ', reconnect);
  };
  const element = el('div', { class: 'sit-screen' }, canvas, captions, corner, lost);
  let said = '';
  let hideCorner: (() => void) | null = null;

  const sitting = () => sit.phase().phase === 'sitting';
  const showTime = () => {
    time.textContent = clockText(sit.elapsed() ?? 0);
  };
  const showCorner = () => {
    if (!sitting()) return;
    corner.hidden = false;
    showTime();
    hideCorner?.();
    hideCorner = clock.after(CORNER_MS, () => {
      corner.hidden = true;
      hideCorner = null;
    });
  };
  const choose = (choice: Choice) => {
    if (choice === 'begin') deps.begin();
    else if (choice === 'continue') sit.enter();
    else deps.stop();
  };
  const say = (caption: Caption) => {
    const key = JSON.stringify(caption);
    if (key === said) return;
    said = key;
    const buttons = caption.choices.map((choice) => {
      const node = el('button', { class: choice === 'begin' ? 'begin' : 'link', type: 'button' }, LABELS[choice]);
      node.addEventListener('click', () => choose(choice));
      return node;
    });
    captions.replaceChildren(
      ...caption.lines.map((line) => el('p', {}, line)),
      ...(buttons.length > 0 ? [el('p', { class: 'actions' }, ...buttons)] : []),
    );
  };
  const drawFrame = () => {
    const phase = sit.phase();
    say(captionFor(phase, deps.about));
    const gone = phase.phase === 'sitting' && (sit.lostStrap() ?? 0) >= LOST_AFTER_SECS;
    if (sit.lostStrap() === null) stuck = false;
    if (gone) sayLost();
    lost.hidden = !gone;
    if (!corner.hidden) showTime();
    const glow = deps.scene === 'darkroom' && phase.phase === 'sitting' ? sit.glow() : null;
    deps.draw(canvas, sit.frame(deps.reduced), glow);
  };
  const secondStep = () => {
    if (corner.hidden) showCorner();
    else sit.quit();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') return;
    const phase = sit.phase();
    if (event.key === 'Enter') {
      if (event.target instanceof HTMLButtonElement) return;
      if (phase.phase === 'arrival') deps.begin();
      else if (phase.phase === 'streamsUnavailable') sit.enter();
      else if (phase.phase === 'sitting') secondStep();
      return;
    }
    if (isReconnect(event) && !lost.hidden) {
      pick();
      return;
    }
    if (isQuit(event)) {
      if (phase.phase === 'sitting') secondStep();
      else if (captionFor(phase, deps.about).choices.includes('stop')) deps.stop();
      return;
    }
    showCorner();
  };
  const onPointer = (event: Event) => {
    if (event.target instanceof Node && (corner.contains(event.target) || lost.contains(event.target))) return;
    showCorner();
  };

  const stopFrames = deps.frames(drawFrame);
  document.addEventListener('keydown', onKey);
  element.addEventListener('pointerdown', onPointer);
  return {
    element,
    destroy() {
      stopFrames();
      hideCorner?.();
      corner.hidden = true;
      lost.hidden = true;
      document.removeEventListener('keydown', onKey);
      element.removeEventListener('pointerdown', onPointer);
    },
  };
}

/** r on its own, to pick a strap that's gone again. */
function isReconnect(event: KeyboardEvent): boolean {
  return event.key.toLowerCase() === 'r' && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/** The terminal's quit key, q, on its own. */
function isQuit(event: KeyboardEvent): boolean {
  return event.key.toLowerCase() === 'q' && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/** Frames from the browser, at most 30 a second; they pause on their own in a hidden tab. */
export function browserFrames(draw: () => void): () => void {
  let last = Number.NEGATIVE_INFINITY;
  let id = requestAnimationFrame(function frame(now) {
    if (now - last >= FRAME_MS - 1) {
      last = now;
      draw();
    }
    id = requestAnimationFrame(frame);
  });
  return () => cancelAnimationFrame(id);
}

/** Draws a frame on a canvas sized to its box and the screen's pixels, on the CLI's dark paper. */
export function canvasDrawer(ink: string): ScreenDeps['draw'] {
  return (canvas, strokes, glow) => {
    const context = sizedContext(canvas);
    if (!context) return;
    paintStrokes(context, strokes, { ink, paper: PAPER.dark, develop: null });
    if (glow !== null) paintDot(context, glow, sceneSquare(canvas.width, canvas.height));
  };
}

/** The canvas's 2D context, its size kept to its box at the screen's pixel ratio. */
export function sizedContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const ratio = window.devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return canvas.getContext('2d');
}
