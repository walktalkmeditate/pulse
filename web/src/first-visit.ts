import { el, HeldFocus, prose } from './dom';
import { HearButton } from './hear';
import type { Place } from './lake/camera';
import { MoonCaption, putUnderSeal } from './lake/captions';
import { exampleSeals } from './lake/examples';
import type { Floating } from './lake/floating';
import type { Lake, Layer } from './lake/lake';
import { SealLinks } from './lake/seal-links';
import { SealOnWater } from './lake/seal-on-water';
import { Walk } from './lake/walk';
import { BEGIN_HREF, exampleHref, MINUTE_HREF } from './routes';
import { sealWords } from './sit-words';
import type { Song } from './song';
import { type Part, STORY, scrollMix } from './story';
import { Telling } from './telling';
import type { Theme } from './theme';
import { importButton } from './transfer';
import type { Opened } from './types';

const HEADER_FADES = { from: 72, to: 108 };
const CLOCK_ALPHA = 0.9;
const CORONA_REACH = 1.36;
const SEAL_REACH = 1.12;
const SHOWN = 0.6;
const TIMED: Place[] = ['breath', 'settling', 'moving', 'inStep', 'close'];
const SONG_WORDS =
  'Twenty minutes in forty seconds. Each breath is a note, and the low tone under them is your heart. The wooden knock is your knee.';
const PLACES_TO_SIT: [string, string][] = [
  ['In your browser', 'Chrome or Edge, on a computer or an Android phone, with a Polar H10 around your chest.'],
  [
    'In your terminal',
    '`brew install walktalkmeditate/tap/pulse`, then `pulse sit`. `pulse export` brings those sits here.',
  ],
  ['Yours alone', 'There’s no account, and nothing is uploaded. Export every sit whenever you like.'],
];

export interface FirstVisitDeps {
  lake: Pick<Lake, 'scrolled' | 'show' | 'seat' | 'lantern' | 'beat' | 'ring' | 'stir' | 'breathe'>;
  inkOf(practice: string, theme: Theme): string;
  bell(): void;
  song: Pick<Song, 'play' | 'stop' | 'moment'>;
  /** The example seals, afloat. */
  floating: Floating;
  heron: Layer;
  reduced: boolean;
  today: Date;
  onImport(files: File[]): void;
  /** Whether the pilgrim comes along from a sibling site, and walks in. */
  arriving: boolean;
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
  private readonly links: SealLinks;
  private readonly hear: HearButton;
  private readonly sections: HTMLElement[];
  private scrollY = 0;
  private walk: Walk | null = null;
  private readonly focus: HeldFocus;

  constructor(
    example: Opened,
    private readonly deps: FirstVisitDeps,
  ) {
    const { lake, inkOf, bell, song, reduced, today, onImport } = deps;
    this.moon = new MoonCaption(today);
    this.hear = new HearButton(song, example, 'plain');
    this.telling = new Telling(example, { lake, water: new SealOnWater(inkOf), bell, sung: () => this.hear.moment, reduced });
    this.links = new SealLinks(
      'Example sits',
      exampleSeals().map(({ id, seal }, i) => ({ id, href: exampleHref(i + 1), name: `An example: ${sealWords(seal)}` })),
    );
    this.sections = STORY.map((part) => {
      if (part.place === 'arrival') return this.arrival(part);
      if (part.place === 'end') return ending(part, onImport);
      if (part.place !== 'close') return chapter(part);
      return chapter(part, el('p', { class: 'ways' }, this.hear.element), el('p', { class: 'small' }, SONG_WORDS));
    });
    const [told, end] = [this.sections.slice(0, -1), this.sections.at(-1)!];
    this.element = el('div', { class: 'story' }, ...told, this.links.element, end, this.links.tag, this.clock);
    if (deps.arriving && !reduced) this.walk = this.walkIn();
    this.focus = new HeldFocus(this.element);
  }

  /** Says these under the ways to begin, in place of what was said before. */
  say(...notes: (Node | null)[]): void {
    this.notes.replaceChildren(...notes.filter((note) => note !== null));
  }

  enter(): void {
    this.telling.resume();
    const { lake, floating, heron } = this.deps;
    lake.seat(this.walk === null);
    lake.lantern(this.walk === null);
    this.telling.waiting = this.walk !== null;
    lake.show(...(this.walk ? [this.walk] : []), this.telling, floating, heron, this.moon, {
      over: (scene) => {
        this.links.follow(floating.placed(), scene.view.seals > SHOWN);
        const { near, minutes } = this.telling;
        if (this.clock.textContent !== minutes) this.clock.textContent = minutes;
        this.moon.shown = near === 'arrival';
        if (near !== 'arrival') this.walk?.hurry();
        if (near !== 'close') this.hear.stop();
        this.hear.say();
        putUnderSeal(this.clock, scene, near === 'close' ? SEAL_REACH : CORONA_REACH, TIMED.includes(near) ? CLOCK_ALPHA : 0);
      },
    });
    scrollTo(0, this.scrollY);
    addEventListener('scroll', this.follow, { passive: true });
    addEventListener('resize', this.follow);
    this.follow();
    this.focus.giveBack();
  }

  leave(): void {
    this.scrollY = scrollY;
    this.walk?.hurry();
    this.walk = null;
    this.hear.stop();
    this.hear.say();
    this.links.forget();
    this.focus.take();
    removeEventListener('scroll', this.follow);
    removeEventListener('resize', this.follow);
  }

  private walkIn(): Walk {
    const { lake } = this.deps;
    return new Walk({
      ring: (x, z) => lake.ring(x, z, 'touch'),
      arrived: () => {
        this.telling.waiting = false;
        lake.seat(true);
        lake.lantern(true);
      },
    });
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

function chapter({ place, title, words }: Part, ...more: HTMLElement[]): HTMLElement {
  return el('section', { class: place === 'gather' ? 'gather' : 'chapter' }, el('div', {}, el('h2', {}, title), el('p', {}, words), ...more));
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
