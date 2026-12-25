// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Stroke } from '../types';
import { frameOf, viewAt } from './camera';
import type { Scene } from './lake';
import { LOOKS } from './looks';
import { Rings } from './rings';
import { type SitPicture, SitOnWater } from './sit-on-water';

const RIM: Stroke = { d: 'M0.7848 0.5L0.5 0.5', width: 0.01, alpha: 0.8, fill: null, band: null };
const PICTURE: SitPicture = { practice: 'zazen', strokes: [RIM], develop: null, glow: null };

let strokes: { alpha: number; transform: number[] }[];
let covers: { color: string }[];
let dots: number;

beforeEach(() => {
  vi.stubGlobal('Path2D', class {});
  [strokes, covers, dots] = [[], [], 0];
});

afterEach(() => vi.unstubAllGlobals());

function scene(dt = 1 / 30): Scene {
  const frame = frameOf(1440, 900);
  let transform: number[] = [];
  const pen = {
    globalAlpha: 1,
    fillStyle: '',
    save: () => {},
    restore: () => {},
    transform: (...to: number[]) => (transform = to),
    stroke: () => void strokes.push({ alpha: pen.globalAlpha, transform }),
    fillRect: () => void covers.push({ color: pen.fillStyle }),
    beginPath: () => {},
    arc: () => {},
    fill: () => void (dots += 1),
  };
  return {
    pen: pen as unknown as CanvasRenderingContext2D,
    density: 1,
    view: viewAt('sit', frame),
    frame,
    look: LOOKS.dark,
    now: 1,
    dt,
    reduced: false,
    rings: new Rings(),
    waves: [],
    stir: 0,
    breath: 0.5,
  };
}

function pass(water: SitOnWater, secs: number): void {
  for (let gone = 0; gone < secs; gone += 1 / 30) {
    const frame = scene();
    water.under(frame);
    water.over(frame);
  }
}

describe('a sit on the water', () => {
  it('writes the core’s seal around the stone, its rim one unit from the middle', () => {
    // #given
    const water = new SitOnWater(() => '#c8a87a');
    water.show(PICTURE);
    const { view, frame } = scene();
    // #when
    pass(water, 0.02);
    const [side, , , , left] = strokes[0]!.transform;
    // #then
    expect(left! + side! * 0.5).toBeCloseTo(view.cx * frame.width, 6);
    expect(side! * 0.2848).toBeCloseTo(frame.focal / view.dist, 0);
  });

  it('fades into the water once let go, then is gone', () => {
    // #given
    const water = new SitOnWater(() => '#c8a87a');
    water.show(PICTURE);
    pass(water, 0.1);
    // #when
    water.show(null);
    pass(water, 0.4);
    const fading = strokes.at(-1)!.alpha;
    pass(water, 3);
    const drawn = strokes.length;
    pass(water, 1);
    // #then
    expect(fading).toBeGreaterThan(0);
    expect(fading).toBeLessThan(0.8);
    expect(strokes).toHaveLength(drawn);
  });

  it('gives way at once to the seal that floats in its place', () => {
    // #given
    const water = new SitOnWater(() => '#c8a87a');
    water.show(PICTURE);
    pass(water, 0.1);
    const drawn = strokes.length;
    // #when
    water.handOver();
    pass(water, 0.1);
    // #then
    expect(strokes).toHaveLength(drawn);
  });

  it('takes at least a third of a second to go dark, then shows only the dot', () => {
    // #given
    const water = new SitOnWater(() => '#c8a87a');
    water.show({ ...PICTURE, strokes: [], glow: 1 });
    // #when
    pass(water, 0.3);
    const early = water.covers();
    pass(water, 9);
    // #then
    expect([early, water.covers()]).toEqual([false, true]);
    expect(covers.at(-1)!.color).toBe('rgba(7,9,12,1)');
    expect(dots).toBeGreaterThan(0);
  });

  it('comes out of the dark again as the finished seal develops', () => {
    // #given
    const water = new SitOnWater(() => '#c8a87a');
    water.show({ ...PICTURE, strokes: [], glow: 1 });
    pass(water, 9);
    // #when
    water.show({ ...PICTURE, develop: 0.5 });
    pass(water, 0.1);
    const first = water.covers();
    pass(water, 16);
    const before = covers.length;
    pass(water, 0.1);
    // #then
    expect(first).toBe(false);
    expect(covers).toHaveLength(before);
  });
});
