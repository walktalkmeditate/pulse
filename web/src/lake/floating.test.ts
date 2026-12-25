// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Drawn, recordCanvases } from './recording-canvas';
import { exampleSeals } from './examples';
import { Floating, MOST_AFLOAT, sizeOf } from './floating';
import { frameOf, viewAt } from './camera';
import type { Scene } from './lake';
import { LOOKS } from './looks';
import { Rings } from './rings';

let drawn: Drawn;

beforeEach(() => {
  drawn = recordCanvases();
});

afterEach(() => drawn.restore());

function scene(place: 'gather' | 'breath'): Scene {
  const frame = frameOf(1440, 900);
  return {
    pen: document.createElement('canvas').getContext('2d')!,
    density: 1,
    view: viewAt(place, frame),
    frame,
    look: LOOKS.dark,
    now: 1,
    dt: 1 / 60,
    reduced: false,
    rings: new Rings(),
    waves: [],
    stir: 0,
    breath: 0.5,
  };
}

const strokes = () => drawn.calls.filter((call) => call === 'stroke').length;

describe('the seals on the lake', () => {
  it('begin as twelve examples in five inks, the newest first', () => {
    // #when
    const days = exampleSeals().map(({ seal }) => seal.caption.startedAt);
    const practices = new Set(exampleSeals().map(({ seal }) => seal.practice));
    // #then
    expect(days).toHaveLength(12);
    expect(days).toEqual([...days].sort().reverse());
    expect(practices.size).toBe(5);
  });

  it('float only where the lake shows them', () => {
    // #given
    const floating = new Floating(() => '#a8d8d0');
    floating.set(exampleSeals());
    // #when
    floating.under(scene('breath'));
    const above = strokes();
    floating.under(scene('gather'));
    // #then
    expect(above).toBe(0);
    expect(strokes()).toBeGreaterThan(12);
  });

  it('are at most fourteen, the newest', () => {
    // #given
    const floating = new Floating(() => '#a8d8d0');
    const [first] = exampleSeals();
    // #when
    floating.set(Array.from({ length: 40 }, (_, i) => ({ id: `sit ${i}`, seal: first!.seal })));
    // #then
    expect(floating.afloat.map(({ id }) => id)).toEqual(Array.from({ length: MOST_AFLOAT }, (_, i) => `sit ${i}`));
  });

  it('are larger for a longer sit, up to forty-five minutes', () => {
    // #given
    const sizes = [5, 20, 45, 90].map(sizeOf);
    // #then
    expect(sizes[0]).toBeLessThan(sizes[1]!);
    expect(sizes[1]).toBeLessThan(sizes[2]!);
    expect(sizes[2]).toBe(sizes[3]);
  });
});
