import { el, HeldFocus, prose } from './dom';
import { MoonCaption } from './lake/captions';
import type { Floating } from './lake/floating';
import { MOST_AFLOAT } from './lake/floating';
import type { Lake, Layer, Scene } from './lake/lake';
import { restUnderPaper } from './lake/resting';
import { SealLinks } from './lake/seal-links';
import { BEGIN_HREF, sitHref } from './routes';
import { dayWords, sitWords } from './sit-words';
import { capital, counted, numberWords } from './spoken';
import type { Listing } from './types';

const RISE_SECS = 3;
const SHOWN = 0.6;
const FIRST_IN_TERMINAL = 'No sits yet. Record one with `pulse sit`.';

export interface HomeDeps {
  lake: Pick<Lake, 'go' | 'show' | 'seat' | 'rest'>;
  floating: Floating;
  /** What else is on the water, as the dark a sit is still coming out of. */
  beneath: Layer[];
  heron: Layer;
  /** Takes the kept sit's own seal off the stone, once its floating one is there. */
  handOver(): void;
  /** Whether sits are recorded here, and not only in the terminal. */
  canBegin: boolean;
  /** The sit just kept, which leaves the stone to join the others. */
  joined: string | null;
  today: Date;
  /** What needs saying at once, under the way to begin. */
  notes: (Node | null)[];
  /** The practices, the wall and the rest, on paper below the lake. */
  below: (Node | null)[];
}

/** Coming back: an empty stone among your newest sits, and the wall of them all below. */
export class HomeView implements Layer {
  readonly element: HTMLElement;
  /** Its tiles are pictures in the theme's colors, so a new theme needs them drawn again. */
  readonly themed = true;
  private readonly words = el('p', {});
  private readonly links: SealLinks;
  private readonly kept: HTMLElement | null;
  private readonly moon: MoonCaption;
  private joined: string | null;
  private stopResting = () => {};
  private readonly focus: HeldFocus;

  constructor(
    private readonly listing: Listing,
    private readonly deps: HomeDeps,
  ) {
    const { canBegin, joined, today, notes, below } = deps;
    this.joined = joined;
    this.moon = new MoonCaption(today);
    this.say();
    this.kept = joined === null ? null : el('p', { class: 'kept', role: 'status' }, 'Kept. ', el('a', { href: sitHref(joined) }, 'See this sit'));
    const newest = listing.sits.slice(0, MOST_AFLOAT).map(({ file, summary }) => {
      const name = `${capital(sitWords(summary))}, ${dayWords(summary.startedAt, today)}`;
      return { id: file, href: sitHref(file), name };
    });
    this.links = new SealLinks('Your newest sits', newest, () => scrollTo(0, 0));
    this.element = el(
      'div',
      { class: 'home' },
      el(
        'section',
        { class: 'stone' },
        el(
          'div',
          {},
          el('h1', {}, 'The stone is yours.'),
          this.kept,
          this.words,
          canBegin && el('p', { class: 'ways' }, el('a', { class: 'go', href: BEGIN_HREF }, 'Begin a sit')),
          el('div', { class: 'notes' }, ...notes),
        ),
        this.moon.element,
      ),
      this.links.element,
      this.links.tag,
      el('div', { class: 'below' }, ...below),
    );
    this.focus = new HeldFocus(this.element);
  }

  enter(): void {
    const { lake, floating, beneath, heron, handOver } = this.deps;
    floating.set(
      this.listing.sits.map(({ file, seal }) => ({ id: file, seal })),
      this.joined,
    );
    if (this.joined !== null) handOver();
    lake.show(...beneath, floating, heron, this.moon, this);
    lake.seat(false);
    void lake.go('home', this.joined === null ? undefined : RISE_SECS);
    this.stopResting = restUnderPaper(lake);
    if (this.joined === null) this.focus.giveBack();
    else this.kept?.querySelector('a')?.focus({ preventScroll: true });
  }

  leave(): void {
    this.stopResting();
    this.focus.take();
    this.kept?.remove();
    this.joined = null;
    this.links.forget();
    this.say();
  }

  over({ view }: Scene): void {
    this.links.follow(this.deps.floating.placed(), view.seals > SHOWN);
  }

  private say(): void {
    const { canBegin, today } = this.deps;
    const none = this.listing.sits.length === 0 && !canBegin;
    this.words.replaceChildren(...prose(none ? FIRST_IN_TERMINAL : homeWords(this.listing, this.joined, today)));
  }
}

/** "Thirteen sits on the lake. The latest is twenty minutes of zazen, on December 16." */
export function homeWords({ sits }: Listing, justKept: string | null, today: Date): string {
  const [latest] = sits;
  if (!latest) return 'No sits yet.';
  const when = latest.file === justKept ? 'just now' : `on ${dayWords(latest.summary.startedAt, today)}`;
  const count = capital(counted(sits.length, 'sit'));
  const where = sits.length > MOST_AFLOAT ? `, the newest ${numberWords(MOST_AFLOAT)} on the lake` : ' on the lake';
  return `${count}${where}. ${sits.length === 1 ? 'It was' : 'The latest is'} ${sitWords(latest.summary)}, ${when}.`;
}
