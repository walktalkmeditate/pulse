// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FirstVisit, type FirstVisitDeps } from './first-visit';
import { frameOf, type Place, type ScrollMix, viewAt } from './lake/camera';
import { exampleSeals } from './lake/examples';
import { Floating } from './lake/floating';
import type { Layer, Scene } from './lake/lake';
import { LOOKS } from './lake/looks';
import { recordCanvases } from './lake/recording-canvas';
import { Walk } from './lake/walk';
import { loadRealCore } from './real-core';
import { STORY } from './story';
import type { Opened } from './types';
import { exampleSit, inkOf } from './wasm';

let sit: Opened;
let mixes: ScrollMix[];
let layers: Layer[];
let picked: string[][];
let story: FirstVisit;
let playing: boolean;
let floating: Floating;
const heron: Layer = {};
let did: string[];

beforeAll(() => {
  loadRealCore();
  sit = exampleSit();
});

beforeEach(() => {
  mixes = [];
  layers = [];
  picked = [];
  playing = false;
  floating = new Floating(() => '#c8a87a');
  floating.set(exampleSeals());
  vi.stubGlobal('scrollTo', (_x: number, y: number) => {
    vi.stubGlobal('scrollY', y);
  });
  vi.stubGlobal('scrollY', 0);
  build();
});

function build(over: Partial<FirstVisitDeps> = {}): void {
  did = [];
  const lake: FirstVisitDeps['lake'] = {
    scrolled: (mix) => void mixes.push(mix),
    show: (...shown) => {
      layers = shown;
    },
    seat: (taken) => void did.push(taken ? 'seated' : 'empty'),
    lantern: (lit) => void did.push(lit ? 'lit' : 'dark'),
    beat: () => {},
    ring: () => {},
    stir: () => {},
    breathe: () => {},
  };
  story = new FirstVisit(sit, {
    lake,
    inkOf,
    bell: () => {},
    song: {
      play: () => void (playing = true),
      stop: () => void (playing = false),
      moment: (of) => (playing && of === sit ? 480 : null),
    },
    floating,
    heron,
    reduced: false,
    today: new Date('2026-12-24T12:00:00Z'),
    onImport: (files) => void picked.push(files.map((file) => file.name)),
    arriving: false,
    ...over,
  });
  document.body.replaceChildren(story.element);
}

afterEach(() => {
  story.leave();
  vi.unstubAllGlobals();
});

const text = (selector: string) => [...story.element.querySelectorAll(selector)].map((found) => found.textContent);

describe('the first visit', () => {
  it('tells the story in the page’s own headings and words, in order', () => {
    // #then
    expect(text('h1')).toEqual([STORY[0]!.title]);
    expect(text('h2')).toEqual(STORY.slice(1).map((part) => part.title));
    for (const { words } of STORY) expect(story.element.textContent).toContain(words);
  });

  it('leads to a sit, a minute without a strap, and the terminal', () => {
    // #given
    const ways = [...story.element.querySelectorAll('section a')].map((a) => [a.textContent, a.getAttribute('href')]);
    // #then
    expect(ways).toEqual([
      ['Begin a sit', '#/begin'],
      ['Try a minute without a strap', '#/minute'],
      ['Begin a sit', '#/begin'],
    ]);
    expect(text('code')).toEqual(['brew install walktalkmeditate/tap/pulse', 'pulse sit', 'pulse export']);
    expect(text('h3')).toEqual(['In your browser', 'In your terminal', 'Yours alone']);
    expect(story.element.textContent).toContain('Recording needs a Polar H10 strap, and Chrome or Edge.');
    expect(story.element.textContent).toContain('nothing is uploaded');
  });

  it('imports the zips and session files picked', () => {
    // #given
    const input = story.element.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [new File([''], 'pulse-sits.zip')] });
    // #when
    input.dispatchEvent(new Event('change'));
    // #then
    expect(picked).toEqual([['pulse-sits.zip']]);
  });

  it('puts notes right under the ways in', () => {
    // #given
    const note = document.createElement('p');
    note.textContent = 'A sit was cut short.';
    // #when
    story.say(note, null);
    // #then
    expect(story.element.querySelector('section')?.contains(note)).toBe(true);
    // #when
    story.say(null);
    // #then
    expect(note.isConnected).toBe(false);
  });

  it('names tonight’s moon', () => {
    // #then
    expect(text('.moon-caption')).toEqual(['Tonight, a full moon']);
  });

  it('follows the scroll while it is up, and lets go when left', () => {
    // #given
    story.enter();
    const entered = mixes.length;
    // #when
    window.dispatchEvent(new Event('scroll'));
    const followed = mixes.length;
    story.leave();
    window.dispatchEvent(new Event('scroll'));
    // #then
    expect([entered, followed, mixes.length]).toEqual([1, 2, 2]);
    expect(layers).toEqual(expect.arrayContaining([floating, heron]));
  });

  it('comes back to where the scroll was', () => {
    // #given
    story.enter();
    vi.stubGlobal('scrollY', 2400);
    story.leave();
    vi.stubGlobal('scrollY', 0);
    // #when
    story.enter();
    // #then
    expect(scrollY).toBe(2400);
  });

  it('gives the focus back to the link that led away', () => {
    // #given
    story.enter();
    const link = story.element.querySelector<HTMLElement>('a[href="#/minute"]')!;
    link.focus();
    story.leave();
    document.body.replaceChildren();
    document.body.replaceChildren(story.element);
    // #when
    story.enter();
    // #then
    expect(document.activeElement).toBe(link);
  });

  it('lets each example be looked into while they gather, and says it is one', () => {
    // #given
    const drawn = recordCanvases();
    story.enter();
    const links = [...story.element.querySelectorAll<HTMLAnchorElement>('.afloat a')];
    const show = (place: Place) => {
      const frame = frameOf(1440, 900);
      const pen = document.createElement('canvas').getContext('2d')!;
      const scene = { pen, frame, view: viewAt(place, frame), look: LOOKS.dark, dt: 0.1, now: 1 } as Scene;
      floating.under(scene);
      for (const layer of layers) if (layer !== floating) layer.over?.(scene);
      return links.filter((link) => !link.hidden).length;
    };
    // #when
    const [breath, gather] = [show('breath'), show('gather')];
    drawn.restore();
    // #then
    expect(breath).toBe(0);
    expect(gather).toBeGreaterThan(8);
    expect(links[0]!.getAttribute('href')).toBe('#/example/1');
    expect(links[0]!.getAttribute('aria-label')).toBe('An example: twenty minutes of zazen');
    expect(story.element.querySelector('.gather')!.textContent).toContain('Touch one to look into it.');
  });

  describe('someone walking in from a sibling site', () => {
    const walkers = () => layers.filter((layer) => layer instanceof Walk);

    it('is waited for by an empty, unlit stone', () => {
      // #given
      build({ arriving: true });
      // #when
      story.enter();
      // #then
      expect(walkers()).toHaveLength(1);
      expect(did).toEqual(['empty', 'dark']);
    });

    it('sits down once there, and does not walk in again', () => {
      // #given
      build({ arriving: true });
      story.enter();
      // #when
      (walkers()[0] as Walk).hurry();
      const there = did.slice(2);
      story.leave();
      story.enter();
      // #then
      expect(there).toEqual(['seated', 'lit']);
      expect(walkers()).toEqual([]);
    });

    it('is seated at once when the page is left', () => {
      // #given
      build({ arriving: true });
      story.enter();
      // #when
      story.leave();
      // #then
      expect(did.slice(2)).toEqual(['seated', 'lit']);
    });

    it('is already seated for anyone else, and when motion is reduced', () => {
      for (const over of [{ arriving: false }, { arriving: true, reduced: true }]) {
        // #given
        build(over);
        // #when
        story.enter();
        // #then
        expect(walkers()).toEqual([]);
        expect(did).toEqual(['seated', 'lit']);
        story.leave();
      }
    });
  });

  describe('the song at its end', () => {
    const hear = () => [...story.element.querySelectorAll('button')].find((button) => /Hear|Stop/.test(button.textContent!))!;
    const frame = () => {
      const scene = { frame: frameOf(1440, 900), view: viewAt('close', frameOf(1440, 900)), dt: 0.1, now: 1 } as Scene;
      for (const layer of layers) if (!(layer instanceof Floating)) layer.over?.(scene);
    };
    /** Scrolls to a part, as jsdom has no layout of its own. */
    const scrollTo = (place: Place) => {
      const at = STORY.findIndex((part) => part.place === place);
      [...story.element.querySelectorAll('section')].forEach((section, i) => {
        section.getBoundingClientRect = () => ({ top: (i - at) * 1000, height: innerHeight }) as DOMRect;
      });
      Object.defineProperty(document.documentElement, 'scrollHeight', { value: 9000 + innerHeight, configurable: true });
      vi.stubGlobal('scrollY', at * 1000);
      window.dispatchEvent(new Event('scroll'));
    };

    it('is offered under the closing bell, in words that say what it is', () => {
      // #given
      const part = hear().closest('section')!;
      // #then
      expect(part.querySelector('h2')!.textContent).toBe('The bell again.');
      expect(part.textContent).toContain('Twenty minutes in forty seconds.');
    });

    it('plays, says how to stop it, and says so once it has ended', () => {
      // #given
      story.enter();
      scrollTo('close');
      // #when
      hear().click();
      const during = [playing, hear().textContent];
      playing = false;
      frame();
      // #then
      expect(during).toEqual([true, 'Stop']);
      expect(hear().textContent).toBe('Hear this sit');
    });

    it('stops when asked, when the scroll goes elsewhere, and when the page is left', () => {
      // #given
      const after = (act: () => void) => {
        story.enter();
        scrollTo('close');
        hear().click();
        frame();
        const stillPlaying = playing;
        act();
        frame();
        return [stillPlaying, playing];
      };
      // #then
      expect(after(() => hear().click())).toEqual([true, false]);
      expect(after(() => scrollTo('gather'))).toEqual([true, false]);
      expect(after(() => story.leave())).toEqual([true, false]);
    });
  });
});
