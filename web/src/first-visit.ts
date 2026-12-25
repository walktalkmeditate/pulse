import { el, prose } from './dom';
import type { Place } from './lake/camera';
import { MoonCaption, putUnderSeal } from './lake/captions';
import { exampleSeals } from './lake/examples';
import { Floating } from './lake/floating';
import type { Lake } from './lake/lake';
import { SealOnWater } from './lake/seal-on-water';
import { BEGIN_HREF, MINUTE_HREF } from './routes';
import { type Part, STORY, scrollMix } from './story';
import { Telling } from './telling';
import type { Theme } from './theme';
import { importButton } from './transfer';
import type { Opened } from './types';

const HEADER_FADES = { from: 72, to: 108 };
const CLOCK_ALPHA = 0.8;
const CORONA_REACH = 1.36;
const SEAL_REACH = 1.12;
const TIMED: Place[] = ['breath', 'settling', 'moving', 'inStep', 'close'];
const PLACES_TO_SIT: [string, string][] = [
  ['In your browser', 'Chrome or Edge, on a computer or an Android phone, with a Polar H10 around your chest.'],
  [
    'In your terminal',
    '`brew install walktalkmeditate/tap/pulse`, then `pulse sit`. `pulse export` brings those sits here.',
  ],
  ['Yours alone', 'There’s no account, and nothing is uploaded. Export every sit whenever you like.'],
];

export interface FirstVisitDeps {
  lake: Pick<Lake, 'scrolled' | 'show' | 'seat' | 'beat' | 'ring' | 'stir' | 'breathe'>;
  inkOf(practice: string, theme: Theme): string;
  bell(): void;
  reduced: boolean;
  today: Date;
  onImport(files: File[]): void;
}

/**
 * The website before this browser holds any sits: a sit told by scrolling,
 * which is also how to read a seal, and the ways to begin one.
 */
export class FirstVisit {
  readonly element: HTMLElement;
  readonly rings = true;
  private readonly notes = el('div', { class: 'notes' });
  private readonly clock = el('p', { class: 'clock', 'aria-hidden': 'true' });
  private readonly moon: MoonCaption;
  private readonly telling: Telling;
  private readonly floating: Floating;
  private readonly sections: HTMLElement[];
  private scrollY = 0;
  private held: Element | null = null;

  constructor(
    example: Opened,
    private readonly deps: FirstVisitDeps,
  ) {
    const { lake, inkOf, bell, reduced, today, onImport } = deps;
    this.moon = new MoonCaption(today);
    this.telling = new Telling(example, { lake, water: new SealOnWater(inkOf), bell, reduced });
    this.floating = new Floating(inkOf);
    this.floating.set(exampleSeals());
    this.sections = STORY.map((part) => {
      if (part.place === 'arrival') return this.arrival(part);
      return part.place === 'end' ? ending(part, onImport) : chapter(part);
    });
    this.element = el('div', { class: 'story' }, ...this.sections, this.clock);
  }

  /** Says these under the ways to begin, in place of what was said before. */
  say(...notes: (Node | null)[]): void {
    this.notes.replaceChildren(...notes.filter((note) => note !== null));
  }

  enter(): void {
    this.telling.resume();
    this.deps.lake.seat(true);
    this.deps.lake.show(this.telling, this.floating, this.moon, {
      over: (scene) => {
        const { near, minutes } = this.telling;
        if (this.clock.textContent !== minutes) this.clock.textContent = minutes;
        this.moon.shown = near === 'arrival';
        putUnderSeal(this.clock, scene, near === 'close' ? SEAL_REACH : CORONA_REACH, TIMED.includes(near) ? CLOCK_ALPHA : 0);
      },
    });
    scrollTo(0, this.scrollY);
    addEventListener('scroll', this.follow, { passive: true });
    addEventListener('resize', this.follow);
    this.follow();
    if (this.held instanceof HTMLElement) this.held.focus({ preventScroll: true });
  }

  leave(): void {
    this.scrollY = scrollY;
    this.held = this.element.contains(document.activeElement) ? document.activeElement : null;
    removeEventListener('scroll', this.follow);
    removeEventListener('resize', this.follow);
  }

  private readonly follow = () => {
    const [height, most] = [innerHeight, Math.max(0, document.documentElement.scrollHeight - innerHeight)];
    const boxes = this.sections.map((section) => section.getBoundingClientRect());
    const stops = STORY.map(({ place }, i) => {
      const middle = boxes[i]!.top + scrollY + boxes[i]!.height / 2 - height / 2;
      return { place, at: i === 0 ? 0 : Math.min(Math.max(middle, 0), most) };
    });
    const mix = scrollMix(stops, scrollY);
    this.telling.scrolled(mix);
    this.deps.lake.scrolled(mix);
    this.fadeUnderHeader();
  };

  /** The words dissolve as they scroll up under the header, which has no ground of its own. */
  private fadeUnderHeader(): void {
    const blocks = this.sections.flatMap((section) => [...section.querySelectorAll<HTMLElement>(':scope > div')]);
    const tops = blocks.map((block) => block.getBoundingClientRect().top);
    blocks.forEach((block, i) => {
      const [from, to] = [HEADER_FADES.from - tops[i]!, HEADER_FADES.to - tops[i]!].map(Math.round);
      block.style.maskImage = to! > 0 ? `linear-gradient(transparent ${from}px, #000 ${to}px)` : '';
    });
  }

  private arrival({ title, words }: Part): HTMLElement {
    return el(
      'section',
      { class: 'arrival' },
      el(
        'div',
        {},
        el('h1', {}, title),
        el('p', {}, words),
        el(
          'p',
          { class: 'ways' },
          el('a', { class: 'go', href: BEGIN_HREF }, 'Begin a sit'),
          el('a', { class: 'plain', href: MINUTE_HREF }, 'Try a minute without a strap'),
        ),
        el('p', { class: 'small' }, 'Recording needs a Polar H10 strap, and Chrome or Edge.'),
        this.notes,
      ),
      el('p', { class: 'cue', 'aria-hidden': 'true' }, 'Scroll through a twenty-minute sit'),
      this.moon.element,
    );
  }
}

function chapter({ place, title, words }: Part): HTMLElement {
  return el('section', { class: place === 'gather' ? 'gather' : 'chapter' }, el('div', {}, el('h2', {}, title), el('p', {}, words)));
}

function ending({ title }: Part, onImport: (files: File[]) => void): HTMLElement {
  return el(
    'section',
    { class: 'ending' },
    el(
      'div',
      {},
      el('h2', {}, title),
      el(
        'p',
        { class: 'ways' },
        el('a', { class: 'go', href: BEGIN_HREF }, 'Begin a sit'),
        ...importButton('Import sits', 'plain', onImport),
      ),
    ),
    el(
      'div',
      { class: 'shore' },
      ...PLACES_TO_SIT.map(([where, how]) => el('div', {}, el('h3', {}, where), el('p', { class: 'small' }, ...prose(how)))),
    ),
  );
}
