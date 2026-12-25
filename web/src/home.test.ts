// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type HomeDeps, HomeView, homeWords } from './home';
import { exampleSeals } from './lake/examples';
import { Floating } from './lake/floating';
import type { Layer, Scene } from './lake/lake';
import { frameOf, viewAt } from './lake/camera';
import { LOOKS } from './lake/looks';
import { type Drawn, recordCanvases } from './lake/recording-canvas';
import { Rings } from './lake/rings';
import { loadRealCore } from './real-core';
import { sitWords } from './sit-words';
import type { Listed, Listing } from './types';

const SEALS = exampleSeals();
const TODAY = new Date('2026-12-24T12:00:00Z');

function sits(n: number, over: Partial<Listed['summary']> = {}): Listed[] {
  return Array.from({ length: n }, (_, i) => {
    const { seal } = SEALS[i % SEALS.length]!;
    const { startedAt, practice, minutes } = seal.caption;
    const summary = { startedAt, practice, durationSecs: minutes * 60, ...over } as Listed['summary'];
    return { file: `sit-${n - i}.pulse.json`, summary, seal, curve: [] };
  });
}

const listing = (n: number, over: Partial<Listed['summary']> = {}): Listing => ({ sits: sits(n, over), problems: [] });

describe('the lake’s words', () => {
  it('count the sits and name the latest', () => {
    // #then
    expect(homeWords(listing(13), null, TODAY)).toBe(
      'Thirteen sits on the lake. The latest is twenty minutes of zazen, on December 16.',
    );
    expect(homeWords(listing(1), null, TODAY)).toBe('One sit on the lake. It was twenty minutes of zazen, on December 16.');
  });

  it('say how many of many float', () => {
    // #then
    expect(homeWords(listing(300), null, TODAY)).toBe(
      '300 sits, the newest fourteen on the lake. The latest is twenty minutes of zazen, on December 16.',
    );
  });

  it('say a sit just kept was just now', () => {
    // #then
    expect(homeWords(listing(2), 'sit-2.pulse.json', TODAY)).toBe(
      'Two sits on the lake. The latest is twenty minutes of zazen, just now.',
    );
  });

  it('give the year of a sit from another one', () => {
    // #then
    expect(homeWords(listing(1), null, new Date('2027-01-02T12:00:00Z'))).toContain('on December 16, 2026.');
  });

  it('say so when there are none', () => {
    // #then
    expect(homeWords(listing(0), null, TODAY)).toBe('No sits yet.');
  });

  it('name a short sit, and your own practice as you typed it', () => {
    // #given
    const [short] = sits(1, { durationSecs: 29, practice: '<b>tea</b>' });
    const [one] = sits(1, { durationSecs: 61, practice: 'body-scan' });
    // #then
    expect([sitWords(short!.summary), sitWords(one!.summary)]).toEqual([
      'less than a minute of <b>tea</b>',
      'one minute of a body scan',
    ]);
  });
});

describe('the way back to the lake', () => {
  let drawn: Drawn;
  let layers: Layer[];
  let did: string[];
  let view: HomeView | null;

  beforeAll(loadRealCore);

  beforeEach(() => {
    drawn = recordCanvases();
    [layers, did, view] = [[], [], null];
    vi.stubGlobal('scrollTo', () => {});
  });

  afterEach(() => {
    view?.leave();
    drawn.restore();
    vi.unstubAllGlobals();
  });

  function home(list: Listing, over: Partial<HomeDeps> = {}): HomeView {
    const made = new HomeView(list, {
      lake: {
        go: (place) => {
          did.push(`go ${place}`);
          return Promise.resolve();
        },
        show: (...shown) => {
          layers = shown;
        },
        seat: (taken) => void did.push(taken ? 'seated' : 'empty'),
        rest: (resting) => void did.push(resting ? 'rest' : 'wake'),
      },
      floating: new Floating(() => '#c8a87a'),
      beneath: [],
      handOver: () => void did.push('handed over'),
      canBegin: true,
      joined: null,
      today: TODAY,
      notes: [],
      below: [],
      ...over,
    });
    view = made;
    document.body.replaceChildren(made.element);
    return made;
  }

  function frame(): void {
    const at = frameOf(1440, 900);
    const scene: Scene = {
      pen: document.createElement('canvas').getContext('2d')!,
      density: 1,
      view: viewAt('home', at),
      frame: at,
      look: LOOKS.dark,
      now: 1,
      dt: 1 / 60,
      reduced: false,
      rings: new Rings(),
      waves: [],
      stir: 0,
      breath: 0.5,
    };
    for (const layer of layers) layer.under?.(scene);
    for (const layer of layers) layer.over?.(scene);
  }

  it('shows an empty stone, with a way to begin', () => {
    // #given
    const page = home(listing(13));
    // #when
    page.enter();
    // #then
    expect(did).toEqual(['empty', 'go home']);
    expect(page.element.querySelector('h1')?.textContent).toBe('The stone is yours.');
    expect(page.element.querySelector('a.go')?.getAttribute('href')).toBe('#/begin');
  });

  it('makes each floating seal a link to its sit, named by practice, length and date', () => {
    // #given
    const page = home(listing(3, { practice: '<b>tea</b>' }));
    page.enter();
    // #when
    frame();
    const links = [...page.element.querySelectorAll<HTMLAnchorElement>('.afloat a')];
    // #then
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '#/sit/sit-3.pulse.json',
      '#/sit/sit-2.pulse.json',
      '#/sit/sit-1.pulse.json',
    ]);
    expect(links[0]?.getAttribute('aria-label')).toBe('Twenty minutes of <b>tea</b>, December 16');
    expect(Number.parseFloat(links[0]!.style.width)).toBeGreaterThan(100);
  });

  it('names a seal while it is pointed at or focused', () => {
    // #given
    const page = home(listing(3));
    page.enter();
    frame();
    const [first] = page.element.querySelectorAll<HTMLAnchorElement>('.afloat a');
    const tag = page.element.querySelector<HTMLElement>('.tag')!;
    // #when
    const before = tag.hidden;
    first!.focus();
    frame();
    const during = [tag.hidden, tag.textContent];
    first!.blur();
    frame();
    // #then
    expect([before, during, tag.hidden]).toEqual([true, [false, 'Twenty minutes of zazen, December 16'], true]);
  });

  it('gives the focus back to what led away', () => {
    // #given
    const page = home(listing(3));
    page.enter();
    const begin = page.element.querySelector<HTMLElement>('a.go')!;
    begin.focus();
    // #when
    page.leave();
    document.body.replaceChildren();
    document.body.replaceChildren(page.element);
    page.enter();
    // #then
    expect(document.activeElement).toBe(begin);
  });

  it('says a sit was kept, with a link to it, until you leave', () => {
    // #given
    const page = home(listing(2), { joined: 'sit-2.pulse.json' });
    page.enter();
    const handed = did.includes('handed over');
    const said = page.element.querySelector('.kept')?.textContent;
    const link = page.element.querySelector('.kept a');
    const focused = document.activeElement === link;
    // #when
    page.leave();
    page.enter();
    // #then
    expect([said, link?.getAttribute('href'), focused, handed]).toEqual(['Kept. See this sit', '#/sit/sit-2.pulse.json', true, true]);
    expect(page.element.querySelector('.kept')).toBeNull();
    expect(page.element.textContent).toContain('on December 16');
  });

  it('has no way to begin under `pulse open`, and says how to record the first', () => {
    // #given
    const page = home(listing(0), { canBegin: false });
    // #then
    expect(page.element.querySelector('a.go')).toBeNull();
    expect(page.element.textContent).toContain('No sits yet. Record one with pulse sit.');
  });

  it('rests the lake once the wall covers it', () => {
    // #given
    const page = home(listing(2));
    page.enter();
    did = [];
    // #when
    vi.stubGlobal('scrollY', innerHeight * 3);
    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('scroll'));
    vi.stubGlobal('scrollY', 0);
    window.dispatchEvent(new Event('scroll'));
    // #then
    expect(did).toEqual(['rest', 'wake']);
  });
});
