import { el, HeldFocus, prose } from './dom';
import { MoonCaption, putBeside } from './lake/captions';
import type { Floating, Placed } from './lake/floating';
import { MOST_AFLOAT } from './lake/floating';
import type { Lake, Layer, Scene } from './lake/lake';
import { BEGIN_HREF, sitHref } from './routes';
import { capital, counted, lengthWords, numberWords, practiceWords } from './spoken';
import type { Listed, Listing, Summary } from './types';
import { MONTHS } from './wall';

const RETURN_SECS = 1.4;
const RISE_SECS = 3;
const LEAST_TARGET = 26;
const TAG_GAP = 12;
const FIRST_IN_TERMINAL = 'No sits yet. Record one with `pulse sit`.';

export interface HomeDeps {
  lake: Pick<Lake, 'go' | 'show' | 'seat' | 'rest'>;
  floating: Floating;
  /** What else is on the water, as the dark a sit is still coming out of. */
  beneath: Layer[];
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
  private readonly links = new Map<string, HTMLAnchorElement>();
  private readonly tag = el('p', { class: 'tag', 'aria-hidden': 'true', hidden: '' });
  private readonly kept: HTMLElement | null;
  private readonly moon: MoonCaption;
  private named: string | null = null;
  private joined: string | null;
  private covered = false;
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
    for (const sit of listing.sits.slice(0, MOST_AFLOAT)) this.links.set(sit.file, this.link(sit));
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
      el('nav', { class: 'afloat', 'aria-label': 'Your newest sits' }, ...this.links.values()),
      this.tag,
      el('div', { class: 'below' }, ...below),
    );
    this.focus = new HeldFocus(this.element);
  }

  enter(): void {
    const { lake, floating, beneath, handOver } = this.deps;
    floating.set(
      this.listing.sits.map(({ file, seal }) => ({ id: file, seal })),
      this.joined,
    );
    if (this.joined !== null) handOver();
    lake.show(...beneath, floating, this.moon, this);
    lake.seat(false);
    void lake.go('home', this.joined === null ? RETURN_SECS : RISE_SECS);
    this.covered = false;
    addEventListener('scroll', this.follow, { passive: true });
    if (this.joined === null) this.focus.giveBack();
    else this.kept?.querySelector('a')?.focus({ preventScroll: true });
  }

  leave(): void {
    removeEventListener('scroll', this.follow);
    this.focus.take();
    this.kept?.remove();
    this.joined = null;
    this.named = null;
    this.say();
  }

  over(scene: Scene): void {
    const placed = new Map(this.deps.floating.placed().map((seal) => [seal.id, seal]));
    for (const [file, link] of this.links) {
      const seal = placed.get(file);
      link.hidden = !seal || scene.view.seals < 0.6;
      if (seal && !link.hidden) lay(link, seal);
    }
    const named = this.named === null ? undefined : placed.get(this.named);
    this.tag.hidden = !named;
    if (named) putBeside(this.tag, named.x, named.y - named.ry - TAG_GAP - this.tag.offsetHeight, 1);
  }

  private say(): void {
    const { canBegin, today } = this.deps;
    const none = this.listing.sits.length === 0 && !canBegin;
    this.words.replaceChildren(...prose(none ? FIRST_IN_TERMINAL : homeWords(this.listing, this.joined, today)));
  }

  private link(sit: Listed): HTMLAnchorElement {
    const { startedAt } = sit.summary;
    const name = `${capital(sitWords(sit.summary))}, ${dayWords(startedAt, this.deps.today)}`;
    const link = el('a', { href: sitHref(sit.file), 'aria-label': name, hidden: '' });
    const point = () => {
      this.named = sit.file;
      this.tag.textContent = name;
    };
    const unpoint = () => {
      if (this.named === sit.file) this.named = null;
    };
    link.addEventListener('pointerenter', point);
    link.addEventListener('pointerleave', unpoint);
    link.addEventListener('focus', () => {
      if (!link.matches(':focus-visible')) return;
      point();
      scrollTo(0, 0);
    });
    link.addEventListener('blur', unpoint);
    return link;
  }

  /** Lets the lake rest while the wall covers it. */
  private readonly follow = () => {
    const covered = scrollY >= innerHeight;
    if (covered === this.covered) return;
    this.covered = covered;
    this.deps.lake.rest(covered);
  };
}

function lay(link: HTMLElement, { x, y, rx, ry }: Placed): void {
  const [width, height] = [2 * rx, Math.max(LEAST_TARGET, 2 * ry)];
  link.style.width = `${width.toFixed(1)}px`;
  link.style.height = `${height.toFixed(1)}px`;
  link.style.transform = `translate(${(x - width / 2).toFixed(1)}px, ${(y - height / 2).toFixed(1)}px)`;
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

/** "twenty minutes of the breath". */
export function sitWords({ durationSecs, practice }: Summary): string {
  const length = durationSecs < 60 ? 'less than a minute' : lengthWords(Math.round(durationSecs / 60));
  return `${length} of ${practiceWords(practice)}`;
}

/** "December 16" in the sit's own local date, with the year when it isn't this one. */
function dayWords(startedAt: string, today: Date): string {
  const [year, month, day] = startedAt.slice(0, 10).split('-').map(Number) as [number, number, number];
  return `${MONTHS[month - 1]} ${day}${year === today.getFullYear() ? '' : `, ${year}`}`;
}
