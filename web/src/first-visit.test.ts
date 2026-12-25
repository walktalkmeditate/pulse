// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FirstVisit } from './first-visit';
import type { ScrollMix } from './lake/camera';
import type { Lake, Layer } from './lake/lake';
import { loadRealCore } from './real-core';
import { STORY } from './story';
import type { Opened } from './types';
import { exampleSit, inkOf } from './wasm';

let sit: Opened;
let mixes: ScrollMix[];
let layers: Layer[];
let picked: string[][];
let story: FirstVisit;

beforeAll(() => {
  loadRealCore();
  sit = exampleSit();
});

beforeEach(() => {
  mixes = [];
  layers = [];
  picked = [];
  vi.stubGlobal('scrollTo', (_x: number, y: number) => {
    vi.stubGlobal('scrollY', y);
  });
  vi.stubGlobal('scrollY', 0);
  const lake: Pick<Lake, 'scrolled' | 'show' | 'seat' | 'beat' | 'ring' | 'stir' | 'breathe'> = {
    scrolled: (mix) => void mixes.push(mix),
    show: (...shown) => {
      layers = shown;
    },
    seat: () => {},
    beat: () => {},
    ring: () => {},
    stir: () => {},
    breathe: () => {},
  };
  story = new FirstVisit(sit, {
    lake,
    inkOf,
    bell: () => {},
    reduced: false,
    today: new Date('2026-12-24T12:00:00Z'),
    onImport: (files) => void picked.push(files.map((file) => file.name)),
  });
  document.body.replaceChildren(story.element);
});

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
    const ways = [...story.element.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')]);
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
    expect(layers.length).toBeGreaterThan(1);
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
});
