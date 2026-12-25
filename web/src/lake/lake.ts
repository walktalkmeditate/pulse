import { localTime } from '../clock';
import { type Hemisphere, seasonOf } from '../season';
import type { Theme } from '../theme';
import { Budget } from './budget';
import { between, frameOf, type Frame, onWater, type Place, type ScrollMix, type Spot, swoop, type View, viewAt, viewOver } from './camera';
import { Falling } from './falling';
import { sized, Stone } from './figures';
import { type LakeLook, LOOKS } from './looks';
import { moonPhase } from './moon';
import { type Ring, type RingKind, Rings } from './rings';
import { moonPlace, movingWater, paintShore, stillWater, type Water } from './water';

const MOST_DENSITY = 2;
const WATER_DENSITY = 1.5;
const SITTING_WATER_DENSITY = 0.5;
const SITTING_FRAME_MS = 1000 / 30;
const LONGEST_STEP = 0.05;
const RETURN_SECS = 1.4;
const SINK_SECS = 2.3;
const RISE_SECS = 2;
const STIR_FADE_SECS = 1.3;
const SEATED_SECS = 0.7;
const TOUCH_PX = 70;
const TOUCH_SECS = 0.12;
const TOUCH_REACH = 9;
/** A pointer's moves are told apart from the ones a browser makes up when the page moves under it. */
const TOUCHES = ['pointerdown', 'keydown', 'wheel', 'scroll'];
const NOT_WATER = 'a, button, input, select, textarea, label, summary, dialog';

/** One frame of the lake, for whatever draws on it. */
export interface Scene {
  pen: CanvasRenderingContext2D;
  density: number;
  view: View;
  frame: Frame;
  look: LakeLook;
  /** Seconds the lake has been moving; it stands still when motion is reduced. */
  now: number;
  /** Seconds since the last frame, moving or not, for what fades. */
  dt: number;
  reduced: boolean;
  rings: Rings;
  /** The rings as they are in this frame. */
  waves: Ring[];
  /** How stirred the water is, from 0 to 1. */
  stir: number;
  /** How full the breath is, from 0 to 1; 0.5 when nobody's is shown. */
  breath: number;
  /** How brightly the stone's lantern burns, from 0 to 1. */
  lantern: number;
  /** Seconds since anyone touched the page, while the lake has been on the screen. */
  idle: number;
}

/** Something drawn on the water, under whoever sits there or over everything. */
export interface Layer {
  /** Whether it hides everything beneath it, so nothing there need be drawn. */
  covers?(): boolean;
  under?(scene: Scene): void;
  over?(scene: Scene): void;
}

/**
 * The lake behind the pages: one camera, one stretch of water, and a stone.
 * Pages say where the camera goes and hand it layers to draw.
 */
export interface Lake {
  readonly element: HTMLElement;
  /** Moves the camera to `place` over `secs`; resolves once it is there, or once it is sent elsewhere. */
  go(place: Place, secs?: number): Promise<void>;
  /** Comes down over a round of water, wherever `spot` says it is on this screen; resolves as `go` does. */
  over(spot: (frame: Frame) => Spot, secs?: number): Promise<void>;
  /** Follows the page's scroll between two places. */
  scrolled(mix: ScrollMix): void;
  look(theme: Theme, hemisphere: Hemisphere): void;
  /** Shows these; what was shown before stays until the camera has gone where it goes next. */
  show(...layers: Layer[]): void;
  /** Seats someone on the stone where a place has a sitter, or leaves it empty. */
  seat(taken: boolean): void;
  /** Lights the stone's lantern, or puts it out. */
  lantern(lit: boolean): void;
  /** A heartbeat: a ring from the stone, while someone is on it. */
  beat(): void;
  ring(x: number, z: number, kind: RingKind): void;
  stir(amount: number): void;
  breathe(fullness: number): void;
  /** Stops drawing while nothing of the lake shows. */
  rest(resting: boolean): void;
  destroy(): void;
}

export interface LakeDeps {
  reduced: boolean;
  /** Calls `tick` with the time in ms before each of the screen's frames, until the returned function is called. */
  frames?: (tick: (ms: number) => void) => () => void;
  today?: () => Date;
}

interface Glide {
  from: View;
  gone: number;
  secs: number;
  arrived: () => void;
}

/** `from` eased toward `to`, arriving once it is as good as there. */
export function toward(from: number, to: number, lifetimes: number): number {
  const next = to + (from - to) * Math.exp(-lifetimes);
  return Math.abs(next - to) < 0.01 ? to : next;
}

export function screenFrames(tick: (ms: number) => void): () => void {
  let id = requestAnimationFrame(function next(ms) {
    id = requestAnimationFrame(next);
    tick(ms);
  });
  return () => cancelAnimationFrame(id);
}

export function createLake({ reduced, frames = screenFrames, today = () => new Date() }: LakeDeps): Lake {
  const element = document.createElement('div');
  element.className = 'lake';
  element.setAttribute('aria-hidden', 'true');
  const ink = document.createElement('canvas');
  ink.className = 'lake-ink';
  const stone = new Stone();
  const rings = new Rings();
  const budget = new Budget();
  const phase = moonPhase(today());

  let frame = frameOf(window.innerWidth, window.innerHeight);
  let density = 1;
  let look = LOOKS.dark;
  let falling: Falling | null = null;
  let layers: Layer[] = [];
  /** What was shown before, on its way out while the camera leaves it. */
  let leaving: Layer[] = [];
  let place: Place = 'arrival';
  let mix: ScrollMix | null = null;
  let spot: ((frame: Frame) => Spot) | null = null;
  let view = viewAt(place, frame);
  let glide: Glide | null = null;
  let resting = false;
  let moving = true;
  /** Whether the water on the screen is out of date, however still it is kept. */
  let stale = true;
  let [now, stirred, breath, idle] = [0, 0, 0.5, 0];
  let [seated, taken] = [1, true];
  let [burning, lit] = [1, true];
  let [lastTick, lastDrawn] = [Number.NaN, Number.NEGATIVE_INFINITY];
  let wanted = '';

  let water = waterOn(document.createElement('canvas'));
  element.append(water.canvas, ink);

  /** Moving water where the browser has WebGL, still water where it doesn't or while it has taken WebGL back. */
  function waterOn(canvas: HTMLCanvasElement): Water {
    const made = movingWater(canvas);
    if (!made) return stillWater(document.createElement('canvas'));
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      swap(stillWater(document.createElement('canvas')));
    });
    canvas.addEventListener('webglcontextrestored', () => {
      const again = movingWater(canvas);
      if (again) swap(again);
    });
    return made;
  }

  function swap(next: Water): void {
    water.canvas.replaceWith(next.canvas);
    water = next;
    size(true);
    stale = true;
  }

  const sitting = () => mix === null && spot === null && (place === 'sit' || place === 'note');

  /** Fits the canvases to the element and says whether they changed; the old shore stays up until the new one is painted. */
  function size(force = false): boolean {
    const [width, height] = [element.clientWidth || window.innerWidth, element.clientHeight || window.innerHeight];
    const ratio = window.devicePixelRatio || 1;
    const waterDensity = sitting() ? SITTING_WATER_DENSITY : Math.min(ratio, WATER_DENSITY);
    const key = [width, height, ratio, waterDensity].join(' ');
    if (!force && key === wanted) return false;
    const shoreStands = !force && wanted !== '' && frame.width === width && frame.height === height;
    wanted = key;
    frame = frameOf(width, height);
    density = Math.min(ratio, MOST_DENSITY);
    water.resize(frame, waterDensity);
    if (!shoreStands) paint();
    return true;
  }

  function paint(): void {
    const [on, forLook, { width, height }] = [water, look, frame];
    paintShore(frame, look, Math.min(window.devicePixelRatio || 1, WATER_DENSITY)).then(
      (shore) => {
        if (on !== water || forLook !== look || width !== frame.width || height !== frame.height) return;
        water.shore(shore);
        stale = true;
        element.classList.add('painted');
      },
      () => element.classList.add('painted'),
    );
  }

  /** Until the first frame there is nothing on the screen to ease from. */
  const begun = () => Number.isFinite(lastDrawn);
  const goal = () => {
    if (mix) return between(mix, frame, reduced);
    return spot ? viewOver(spot(frame), frame) : viewAt(place, frame);
  };

  function leave(secs: number): Promise<void> {
    glide?.arrived();
    return new Promise((arrived) => {
      glide = { from: view, gone: 0, secs: reduced ? 0 : secs, arrived };
      if (resting) land();
    });
  }

  /** Coming up from a seal is a longer way back. */
  const back = () => (view.looked > 0.5 ? RISE_SECS : RETURN_SECS);

  function move(secs: number, aim: () => void): Promise<void> {
    const wasSitting = sitting();
    const left = leave(secs);
    aim();
    if (sitting() !== wasSitting) {
      budget.restart();
      moving = true;
    }
    if (resting) view = goal();
    return left;
  }

  function land(): void {
    const landed = glide;
    glide = null;
    leaving = [];
    view = goal();
    landed?.arrived();
  }

  function moveCamera(dt: number): void {
    if (!glide) {
      leaving = [];
      view = goal();
      return;
    }
    glide.gone += dt;
    if (glide.gone >= glide.secs) land();
    else view = swoop(glide.from, goal(), glide.gone / glide.secs);
  }

  function tick(ms: number): void {
    const gap = Number.isNaN(lastTick) ? 0 : ms - lastTick;
    lastTick = ms;
    if (resting) return;
    if (sitting()) {
      if (!glide && budget.frame(gap) === 'still') moving = false;
      if (ms - lastDrawn < SITTING_FRAME_MS - 1) return;
    }
    const step = Math.min(LONGEST_STEP, begun() ? (ms - lastDrawn) / 1000 : 0);
    lastDrawn = ms;
    draw(step);
  }

  function draw(step: number): void {
    if (size() || glide) stale = true;
    moveCamera(step);
    seated = toward(seated, taken ? 1 : 0, step / SEATED_SECS);
    burning = toward(burning, lit ? 1 : 0, step / SEATED_SECS);
    const seen: View = { ...view, sitter: view.sitter * seated };
    const dt = reduced ? 0 : step;
    now += dt;
    idle += step;
    stirred *= Math.exp(-dt / STIR_FADE_SECS);
    falling?.step(dt, now);
    const pen = sized(ink, frame.width, frame.height, density);
    if (!pen) return;
    const scene: Scene = { pen, density, view: seen, frame, look, now, dt: step, reduced, rings, waves: rings.at(now), stir: stirred, breath, lantern: burning, idle };
    const shown = [...leaving, ...layers];
    if (!shown.some((layer) => layer.covers?.())) {
      if (moving || stale) water.draw(scene, moonPlace(frame), phase);
      stale = false;
      for (const layer of shown) layer.under?.(scene);
      stone.draw(scene);
      if (!reduced) falling?.draw(pen, view, frame, look.theme, now, 1);
    }
    for (const layer of shown) layer.over?.(scene);
  }

  const ring = (x: number, z: number, kind: RingKind) => {
    if (!reduced) rings.add(x, z, kind, now);
  };

  const onTouch = () => {
    idle = 0;
  };
  let pointer: { x: number; y: number } | null = null;
  let touched = { x: 0, y: 0, at: Number.NEGATIVE_INFINITY };
  const onMove = (event: PointerEvent) => {
    const from = pointer;
    pointer = { x: event.clientX, y: event.clientY };
    const moved = from?.x !== pointer.x || from.y !== pointer.y;
    if (moved) onTouch();
    if (reduced || resting || sitting() || !from) return;
    const under = onWater(view, frame, pointer.x, pointer.y);
    if (!under) return;
    stirred = Math.min(1, stirred + Math.hypot(pointer.x - from.x, pointer.y - from.y) / 1100);
    const apart = Math.hypot(pointer.x - touched.x, pointer.y - touched.y);
    if (apart < TOUCH_PX || now - touched.at < TOUCH_SECS || Math.hypot(under.x, under.z) > TOUCH_REACH) return;
    touched = { ...pointer, at: now };
    rings.add(under.x, under.z, 'touch', now);
  };
  const onDown = (event: PointerEvent) => {
    if (reduced || resting || sitting()) return;
    if (event.target instanceof Element && event.target.closest(NOT_WATER)) return;
    const under = onWater(view, frame, event.clientX, event.clientY);
    if (under) rings.add(under.x, under.z, 'landing', now);
  };
  for (const touch of TOUCHES) window.addEventListener(touch, onTouch, { capture: true, passive: true });
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', onDown, { passive: true });
  const stop = frames(tick);

  return {
    element,
    go: (next, secs) =>
      move(secs ?? back(), () => {
        [mix, spot, place] = [null, null, next];
      }),
    over: (next, secs = SINK_SECS) =>
      move(secs, () => {
        [mix, spot] = [null, next];
      }),
    scrolled(next) {
      if (mix === null) {
        void leave(back());
        budget.restart();
        moving = true;
      }
      [mix, spot] = [next, null];
    },
    look(theme, hemisphere) {
      const season = seasonOf(localTime(today()).slice(0, 10), hemisphere);
      falling = new Falling(season);
      if (look === LOOKS[theme] && wanted !== '') return;
      look = LOOKS[theme];
      stale = true;
      if (wanted !== '') paint();
    },
    show(...next) {
      leaving = [...leaving, ...layers].filter((layer) => !next.includes(layer));
      layers = next;
    },
    seat(next) {
      taken = next;
      if (!begun()) seated = taken ? 1 : 0;
    },
    lantern(next) {
      lit = next;
      if (!begun()) burning = lit ? 1 : 0;
    },
    beat() {
      if (view.sitter * seated > 0.5) ring(0, 0, 'beat');
    },
    ring,
    stir(amount) {
      if (!reduced) stirred = Math.min(1, stirred + amount);
    },
    breathe(fullness) {
      breath = reduced ? 0.5 : fullness;
    },
    rest(next) {
      resting = next;
      if (resting && glide) land();
    },
    destroy() {
      stop();
      glide?.arrived();
      for (const touch of TOUCHES) window.removeEventListener(touch, onTouch, { capture: true });
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
    },
  };
}
