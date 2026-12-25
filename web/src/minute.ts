import { el } from './dom';
import type { Lake, Layer, Scene } from './lake/lake';
import { rgba, type Tone, toneOf } from './lake/looks';
import { BOUNDARY, START_GAP } from './lake/seal-geometry';
import { traceArc, traceDash } from './lake/seal-on-water';
import { counted } from './spoken';
import type { Theme } from './theme';

const MINUTE_SECS = 60;
const TURN = Math.PI * 2;
const RING = 0.392;
const DASH_WIDTH = 0.0145;
const LEAST_DASH_SECS = 0.36;
const LIGHT_RISES_SECS = 1.5;
const LIGHT_FALLS_SECS = 1.9;
const ASK = 'Hold anywhere as you breathe in, and let go as you breathe out.';
const STARTS = 'The minute starts with your first breath.';
const MORE = 'With a strap, pulse writes a ring like this every five minutes, and your heart is in it too.';

export interface MinuteSoFar {
  secs: number;
  /** Each in-breath from its press to its release; null while it is held. */
  holds: [number, number | null][];
  done: boolean;
}

/** A minute of breaths, each held for as long as it is breathed in. Times are in seconds. */
export class Minute {
  private began: number | null = null;
  private holds: [number, number | null][] = [];

  press(now: number): void {
    this.began ??= now;
    if (this.at(now).done || this.held) return;
    this.holds.push([now - this.began, null]);
  }

  release(now: number): void {
    const held = this.held;
    if (held && this.began !== null) held[1] = Math.min(MINUTE_SECS, now - this.began);
  }

  at(now: number): MinuteSoFar {
    const secs = this.began === null ? 0 : Math.min(MINUTE_SECS, now - this.began);
    const done = secs >= MINUTE_SECS;
    return { secs, holds: this.holds.map(([from, to]) => [from, to ?? (done ? MINUTE_SECS : null)]), done };
  }

  private get held(): [number, number | null] | undefined {
    const last = this.holds.at(-1);
    return last?.[1] === null ? last : undefined;
  }
}

/** The angle of the hour hand, where a ring opens. */
export function hourAngle(date: Date): number {
  return ((date.getHours() % 12) / 12 + date.getMinutes() / 720) * TURN - TURN / 4;
}

export interface MinuteDeps {
  lake: Pick<Lake, 'go' | 'show' | 'seat' | 'ring' | 'breathe'>;
  ink(theme: Theme): string;
  bell(): void;
  /** Whether there is likely a keyboard, to say that its space bar works. */
  keyboard: boolean;
  home(): void;
  /** Seconds, from any start. */
  now(): number;
  today(): Date;
}

/** A minute on the lake without a strap: a press held for each in-breath leaves a dash, and nothing is kept. */
export class MinutePage implements Layer {
  readonly element: HTMLElement;
  readonly rings = true;
  private readonly ask = el('p', { class: 'line' });
  private readonly more = el('p', { class: 'under' });
  private readonly again = el('button', { class: 'go', type: 'button', hidden: '' }, 'Another minute');
  private minute = new Minute();
  private startAngle = 0;
  private light = 0;
  private lit = 0;
  private finished = false;

  constructor(private readonly deps: MinuteDeps) {
    this.again.addEventListener('click', () => {
      this.begin();
      this.element.focus({ preventScroll: true });
    });
    this.element = el(
      'section',
      { class: 'minute', tabindex: '-1' },
      el('h1', { class: 'unseen' }, 'A minute without a strap'),
      el('div', { 'aria-live': 'polite' }, this.ask, this.more),
      el('p', { class: 'ways' }, this.again, el('a', { class: 'plain', href: '#/' }, 'Back to the lake')),
    );
    this.element.addEventListener('pointerdown', (event) => {
      if (!onControl(event)) this.press();
    });
    this.element.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  enter(): void {
    this.deps.lake.show(this);
    this.deps.lake.seat(true);
    void this.deps.lake.go('minute');
    for (const event of ['pointerup', 'pointercancel', 'blur']) addEventListener(event, this.release);
    addEventListener('keydown', this.keyDown);
    addEventListener('keyup', this.keyUp);
    this.begin();
    this.element.focus({ preventScroll: true });
  }

  leave(): void {
    for (const event of ['pointerup', 'pointercancel', 'blur']) removeEventListener(event, this.release);
    removeEventListener('keydown', this.keyDown);
    removeEventListener('keyup', this.keyUp);
    this.deps.lake.breathe(0.5);
  }

  under(scene: Scene): void {
    const now = this.deps.now();
    const { secs, holds, done } = this.minute.at(now);
    const holding = holds.at(-1)?.[1] === null;
    const fade = holding ? LIGHT_RISES_SECS : LIGHT_FALLS_SECS;
    this.light += ((holding ? 1 : 0) - this.light) * (1 - Math.exp(-(now - this.lit) / fade));
    this.lit = now;
    this.deps.lake.breathe(this.light);
    if (done && !this.finished) this.finish(holds.length);
    const alpha = scene.view.minute;
    if (alpha < 0.01) return;
    const ink = toneOf(this.deps.ink(scene.look.theme));
    drawLight(scene, ink, this.light, alpha);
    this.drawRing(scene, ink, alpha, secs, holds);
  }

  private begin(): void {
    this.minute = new Minute();
    this.startAngle = hourAngle(this.deps.today());
    this.finished = false;
    this.lit = this.deps.now();
    this.again.hidden = true;
    this.say(ASK, this.deps.keyboard ? `${STARTS} The space bar works too.` : STARTS);
  }

  private finish(breaths: number): void {
    this.finished = true;
    this.ring();
    this.again.hidden = false;
    this.say(`One minute, ${counted(breaths, 'breath')}.`, MORE);
  }

  private say(line: string, more: string): void {
    this.ask.textContent = line;
    this.more.textContent = more;
  }

  private ring(): void {
    this.deps.lake.ring(0, 0, 'bell');
    this.deps.bell();
  }

  private press(): void {
    const now = this.deps.now();
    const first = this.minute.at(now).holds.length === 0;
    this.minute.press(now);
    if (!first) return;
    this.ring();
    this.say('', '');
  }

  private readonly release = () => this.minute.release(this.deps.now());

  private readonly keyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') this.deps.home();
    if (event.key !== ' ' || this.finished || onControl(event)) return;
    event.preventDefault();
    if (!event.repeat) this.press();
  };

  private readonly keyUp = (event: KeyboardEvent) => {
    if (event.key !== ' ' || this.finished || onControl(event)) return;
    event.preventDefault();
    this.release();
  };

  private drawRing(scene: Scene, ink: Tone, alpha: number, secs: number, holds: MinuteSoFar['holds']): void {
    const { pen } = scene;
    const [from, to] = [this.startAngle + START_GAP, this.startAngle + TURN - START_GAP];
    const angle = (at: number) => from + ((to - from) * at) / MINUTE_SECS;
    pen.lineCap = 'round';
    pen.strokeStyle = rgba(ink, 0.7 * alpha);
    pen.lineWidth = 1.6;
    pen.beginPath();
    traceArc(scene, { radius: BOUNDARY, from, to });
    pen.stroke();
    if (secs > 0) {
      pen.strokeStyle = rgba(ink, 0.2 * alpha);
      pen.lineWidth = 1;
      pen.beginPath();
      traceArc(scene, { radius: RING, from, to: angle(secs) });
      pen.stroke();
    }
    pen.fillStyle = rgba(ink, alpha);
    pen.beginPath();
    for (const [start, end] of holds) {
      const until = Math.max(start + LEAST_DASH_SECS, end ?? secs);
      traceDash(scene, { radius: RING, from: angle(start), to: angle(until), width: DASH_WIDTH });
    }
    pen.fill();
  }
}

/** Whether an event is a button's or a link's own, and so not a breath. */
function onControl({ target }: Event): boolean {
  return target instanceof Element && target.closest('a, button') !== null;
}

function drawLight({ pen, view, frame }: Scene, ink: Tone, light: number, alpha: number): void {
  const [x, y] = [view.cx * frame.width, view.cy * frame.height];
  const size = (frame.focal / view.dist) * (0.55 + 0.75 * light);
  const glow = pen.createRadialGradient(x, y, 0, x, y, size);
  glow.addColorStop(0, rgba(ink, 0.2 * alpha));
  glow.addColorStop(0.72, rgba(ink, 0.1 * alpha));
  glow.addColorStop(1, rgba(ink, 0));
  pen.fillStyle = glow;
  pen.beginPath();
  pen.arc(x, y, size, 0, TURN);
  pen.fill();
}
