import { el } from './dom';
import { HearButton } from './hear';
import type { Frame } from './lake/camera';
import type { Floating } from './lake/floating';
import type { Lake, Layer, Scene } from './lake/lake';
import { restUnderPaper } from './lake/resting';
import { Uncoiled } from './lake/uncoiled';
import { type LookWords, momentWords } from './sit-words';
import type { Song } from './song';
import type { Theme } from './theme';
import type { Opened } from './types';

const KEY_STEP_SECS = 10;
const REACH_PX = { above: 20, below: 30 };

export interface LookDeps {
  lake: Pick<Lake, 'over' | 'show' | 'seat' | 'rest'>;
  floating: Floating;
  song: Pick<Song, 'play' | 'stop' | 'moment'>;
  inkOf(practice: string, theme: Theme): string;
  /** What the sit is called among the seals afloat. */
  id: string;
  words: LookWords;
  /** Whether someone is on the stone. */
  seated: boolean;
  /** Whether the lake is on the screen already, so the camera has somewhere to come from. */
  glides: boolean;
  /** Whether this is the same page built again, its seal already open. */
  opened: boolean;
  /** The rest of the sit's page, on paper below the lake. */
  below: Node[];
  home(): void;
}

/** One sit, looked into: the camera comes down to its seal, which opens into a line of time. */
export class LookView implements Layer {
  readonly element: HTMLElement;
  /** What is below holds pictures in the theme's colors, so a new theme needs it built again. */
  readonly themed = true;
  private readonly uncoiled: Uncoiled;
  private readonly hear: HearButton;
  private readonly reading = el('p', { class: 'reading' });
  private readonly range: HTMLInputElement;
  private pointed: number | null = null;
  private laidFor: Frame | null = null;
  private stopResting = () => {};

  constructor(
    private readonly sit: Opened,
    private readonly deps: LookDeps,
  ) {
    const { id, floating, inkOf, song, words, opened, below } = deps;
    this.uncoiled = new Uncoiled(sit, { id, floating, inkOf });
    if (opened) this.uncoiled.open = 1;
    this.hear = new HearButton(song, sit, 'go');
    this.range = this.moments();
    const audible = sit.reading.beats.length > 1 || sit.reading.breaths.length > 0;
    const back = el('a', { class: 'plain', href: '#/' }, 'Back to the lake');
    this.element = el(
      'div',
      { class: 'look', tabindex: '-1' },
      el(
        'section',
        {},
        this.range,
        this.reading,
        el('h1', { class: 'line' }, words.title),
        el('p', { class: 'under' }, words.story),
        el('p', { class: 'ways' }, audible && this.hear.element, back),
        below.length > 0 && el('p', { class: 'cue', 'aria-hidden': 'true' }, 'Scroll to read it closely'),
      ),
      below.length > 0 && el('div', { class: 'below' }, ...below),
    );
  }

  enter(): void {
    const { lake, floating, id, seated, glides, opened, below } = this.deps;
    floating.look({ id, seal: this.sit.seal });
    lake.seat(seated);
    lake.show(this.uncoiled, floating, this);
    void lake.over(floating.spotOf(id), glides && !opened ? undefined : 0);
    if (below.length > 0) this.stopResting = restUnderPaper(lake);
    addEventListener('keydown', this.onKey);
    void document.fonts?.ready.then(() => {
      this.laidFor = null;
    });
    this.element.focus({ preventScroll: true });
  }

  leave(): void {
    this.uncoiled.fold();
    this.stopResting();
    removeEventListener('keydown', this.onKey);
  }

  over({ frame }: Scene): void {
    const opened = this.uncoiled.open === 1;
    if (this.laidFor !== frame) this.lay(frame);
    this.uncoiled.sung = this.hear.moment;
    this.uncoiled.moment = this.pointed;
    this.hear.say();
    this.range.hidden = !opened;
    const at = this.uncoiled.sung ?? this.pointed;
    const words = at === null ? this.deps.words.reading : momentWords(at, this.uncoiled.heartAt(at));
    this.say(opened ? words : '');
  }

  private say(words: string): void {
    if (this.reading.textContent !== words) this.reading.textContent = words;
  }

  /** The line of time as a control: every moment of it can be pointed at, or reached with the arrow keys. */
  private moments(): HTMLInputElement {
    const { duration } = this.sit.reading;
    const range = el('input', {
      class: 'moments',
      type: 'range',
      min: '0',
      max: String(Math.floor(duration)),
      step: '1',
      value: '0',
      'aria-label': 'A moment of the sit',
      hidden: '',
    });
    const point = (at: number) => {
      this.pointed = Math.min(Math.max(at, 0), duration);
      range.setAttribute('aria-valuetext', momentWords(this.pointed, this.uncoiled.heartAt(this.pointed)));
    };
    const follow = (event: PointerEvent) => {
      const { left, width } = range.getBoundingClientRect();
      point(((event.clientX - left) / width) * duration);
    };
    range.addEventListener('pointerdown', follow);
    range.addEventListener('pointermove', follow);
    range.addEventListener('pointerleave', () => {
      this.pointed = null;
    });
    range.addEventListener('input', () => point(Number(range.value)));
    range.addEventListener('focus', () => {
      if (range.matches(':focus-visible')) point(Number(range.value));
    });
    range.addEventListener('blur', () => {
      this.pointed = null;
    });
    range.addEventListener('keydown', (event) => {
      const way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
      if (!way) return;
      event.preventDefault();
      range.value = String(Number(range.value) + way * KEY_STEP_SECS);
      point(Number(range.value));
    });
    point(0);
    this.pointed = null;
    return range;
  }

  /** Finds the line room above the words at their longest, and lays the control over it. */
  private lay(frame: Frame): void {
    this.laidFor = frame;
    const said = this.reading.textContent;
    this.reading.textContent = this.deps.words.reading;
    this.uncoiled.room = this.reading.offsetTop || Number.POSITIVE_INFINITY;
    this.reading.textContent = said;
    const { left, right, heart, breath } = this.uncoiled.strip(frame);
    const top = heart.top - REACH_PX.above;
    this.range.style.left = `${left}px`;
    this.range.style.width = `${right - left}px`;
    this.range.style.top = `${top}px`;
    this.range.style.height = `${breath + REACH_PX.below - top}px`;
  }

  private readonly onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') this.deps.home();
  };
}
