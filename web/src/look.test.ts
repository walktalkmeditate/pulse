// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { el } from './dom';
import { frameOf, type Spot, viewOver } from './lake/camera';
import { Floating } from './lake/floating';
import type { Layer } from './lake/lake';
import { madeScene } from './lake/made-scene';
import { type Drawn, recordCanvases } from './lake/recording-canvas';
import { stripOf } from './lake/uncoiled';
import { type LookDeps, LookView } from './look';
import { madeSit } from './made-sit';
import { lookWords } from './sit-words';

const FRAME = frameOf(1440, 900);
const breaths = Array.from({ length: 100 }, (_, i): [number, number, boolean] => [i * 10, 3, false]);
const sit = madeSit({ duration: 1200, bpm: () => 60, breaths, settling: 400, movements: [500] });

let drawn: Drawn;
let layers: Layer[];
let did: string[];
let overs: ((frame: typeof FRAME) => Spot)[];
let sung: number | null;
let view: LookView | null;
let floating: Floating;

beforeEach(() => {
  drawn = recordCanvases();
  [layers, did, overs, sung, view] = [[], [], [], null, null];
  floating = new Floating(() => '#c8a87a');
  floating.set([{ id: 'one', seal: sit.seal }]);
  vi.stubGlobal('scrollY', 0);
});

afterEach(() => {
  view?.leave();
  drawn.restore();
  vi.unstubAllGlobals();
});

function look(over: Partial<LookDeps> = {}, of = sit): LookView {
  view = new LookView(of, {
    lake: {
      over: (spot, secs) => {
        overs.push(spot);
        did.push(`over in ${secs ?? 'its own time'}`);
        return Promise.resolve();
      },
      show: (...shown) => {
        layers = shown;
      },
      seat: (taken) => void did.push(taken ? 'seated' : 'empty'),
      rest: (resting) => void did.push(resting ? 'rest' : 'wake'),
    },
    floating,
    song: { play: () => void (sung = 0), stop: () => void (sung = null), moment: (what) => (what === of ? sung : null) },
    inkOf: () => '#c8a87a',
    id: 'one',
    words: lookWords(of, new Date('2026-12-24T12:00:00Z')),
    seated: false,
    glides: true,
    opened: false,
    below: [],
    home: () => void did.push('home'),
    ...over,
  });
  document.body.replaceChildren(view.element);
  view.enter();
  return view;
}

function pass(secs: number): void {
  for (let gone = 0; gone < secs - 1e-9; gone += 0.05) {
    const scene = madeScene({ view: viewOver(overs.at(-1)!(FRAME), FRAME), frame: FRAME, dt: 0.05 });
    for (const layer of layers) layer.under?.(scene);
    for (const layer of layers) layer.over?.(scene);
  }
}

const find = <T extends HTMLElement>(selector: string) => view!.element.querySelector<T>(selector)!;
const range = () => find<HTMLInputElement>('input[type="range"]');
const reading = () => find('.reading').textContent;
const key = (name: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key: name }));

function pointAt(share: number, type = 'pointermove'): void {
  const { left, right } = stripOf(FRAME);
  range().getBoundingClientRect = () => ({ left, width: right - left }) as DOMRect;
  range().dispatchEvent(new MouseEvent(type, { clientX: left + share * (right - left) }));
}

describe('looking into a sit', () => {
  it('comes down to its seal, names it, and has the focus', () => {
    // #when
    look();
    // #then
    expect(did).toEqual(['empty', 'over in its own time']);
    expect(overs[0]!(FRAME)).toEqual(floating.spotOf('one')(FRAME));
    expect(find('h1').textContent).toBe('Twenty minutes of zazen.');
    expect(document.activeElement).toBe(view!.element);
  });

  it('is there at once when the lake wasn’t on the screen', () => {
    // #when
    look({ glides: false });
    // #then
    expect(did).toContain('over in 0');
  });

  it('explains the picture once it is open, and not before', () => {
    // #given
    look();
    // #when
    pass(0.5);
    const early = [reading(), range().hidden];
    pass(3);
    // #then
    expect(early).toEqual(['', true]);
    expect([reading(), range().hidden]).toEqual([expect.stringContaining('Your heart above'), false]);
  });

  it('keeps its line above the words, however little room they leave', () => {
    // #given
    look();
    Object.defineProperty(find('.reading'), 'offsetTop', { value: 240 });
    // #when
    pass(3);
    // #then
    const bottom = Number.parseFloat(range().style.top) + Number.parseFloat(range().style.height);
    expect(bottom).toBeLessThanOrEqual(240);
  });

  it('says the moment pointed at, until the pointer goes', () => {
    // #given
    look();
    pass(3);
    // #when
    pointAt(0.4);
    pass(0.05);
    const during = reading();
    pointAt(0.4, 'pointerleave');
    pass(0.05);
    // #then
    expect(during).toBe('Eight minutes in, about 60 beats a minute');
    expect(reading()).toContain('Your heart above');
  });

  it('is read moment by moment from the keyboard too, in words', () => {
    // #given
    look();
    pass(3);
    // #when
    range().focus();
    range().value = '505';
    range().dispatchEvent(new Event('input'));
    pass(0.05);
    // #then
    expect(range().getAttribute('aria-valuetext')).toBe('Eight minutes in, about 60 beats a minute');
    expect(reading()).toBe('Eight minutes in, about 60 beats a minute');
  });

  it('follows its song while it plays', () => {
    // #given
    look();
    pass(3);
    const hear = find<HTMLButtonElement>('.ways button');
    pointAt(0.4);
    // #when
    hear.click();
    sung = 900;
    pass(0.05);
    const during = [hear.textContent, reading()];
    sung = null;
    pass(0.05);
    // #then
    expect(during).toEqual(['Stop', 'Fifteen minutes in, about 60 beats a minute']);
    expect([hear.textContent, reading()]).toEqual(['Hear this sit', 'Eight minutes in, about 60 beats a minute']);
  });

  it('offers no song where there is nothing to hear', () => {
    // #when
    look({}, madeSit({ duration: 6 }));
    // #then
    expect(view!.element.querySelector('.ways button')).toBeNull();
  });

  it('goes back to the lake by its link, and on Escape', () => {
    // #given
    look();
    // #when
    key('Escape');
    // #then
    expect(did.at(-1)).toBe('home');
    expect(find<HTMLAnchorElement>('.ways a').getAttribute('href')).toBe('#/');
    expect(find('.ways a').textContent).toBe('Back to the lake');
  });

  it('hears no more keys once left', () => {
    // #given
    look();
    view!.leave();
    did = [];
    // #when
    key('Escape');
    // #then
    expect(did).toEqual([]);
  });

  it('is open already when it is built again where it was', () => {
    // #when
    look({ opened: true });
    pass(0.05);
    // #then
    expect(range().hidden).toBe(false);
    expect(did).toContain('over in 0');
  });

  it('has the rest of the sit below it, and lets the lake rest under that', () => {
    // #given
    look({ below: [el('p', { class: 'note' }, 'rain')] });
    // #when
    vi.stubGlobal('scrollY', innerHeight * 2);
    window.dispatchEvent(new Event('scroll'));
    // #then
    expect(find('.below .note').textContent).toBe('rain');
    expect(did.at(-1)).toBe('rest');
  });
});
