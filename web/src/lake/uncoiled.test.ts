// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { madeSit } from '../made-sit';
import type { Opened } from '../types';
import { frameOf, project, type Spot, viewAt, viewOver } from './camera';
import type { Scene } from './lake';
import { madeScene } from './made-scene';
import { type Drawn, recordCanvases } from './recording-canvas';
import { BOUNDARY, ringRadius } from './seal-geometry';
import { type Strip, stripOf, Uncoiled, unrolled } from './uncoiled';

const SPOT: Spot = { x: 1.95, z: -0.7, size: 0.6 };
const FRAME = frameOf(1440, 900);
const VIEW = viewOver(SPOT, FRAME);
const breaths = Array.from({ length: 100 }, (_, i): [number, number, boolean] => [i * 6, 2.5, i % 2 === 0]);
const sit = madeSit({ duration: 600, bpm: () => 60, breaths, movements: [300], settling: 200 });

let drawn: Drawn;

beforeEach(() => {
  drawn = recordCanvases();
  return () => drawn.restore();
});

function scene(over: Partial<Scene> = {}): Scene {
  return madeScene({ view: VIEW, frame: FRAME, ...over });
}

function uncoiled(of: Opened = sit): { layer: Uncoiled; yielded: () => string | null; pass: (secs: number, over?: Partial<Scene>) => void } {
  const floating = { at: () => SPOT, yielded: null as string | null };
  const layer = new Uncoiled(of, { id: 'sit 1', floating, inkOf: () => '#a8d8d0' });
  const pass = (secs: number, over: Partial<Scene> = {}) => {
    for (let gone = 0; gone < secs - 1e-9; gone += 0.05) {
      floating.yielded = null;
      const now = scene({ dt: 0.05, ...over });
      layer.under(now);
      layer.over(now);
    }
  };
  return { layer, yielded: () => floating.yielded, pass };
}

describe('where a moment of the sit lies', () => {
  const at = (open: number, t: number) => unrolled(sit.seal, SPOT, { view: VIEW, frame: FRAME }, stripOf(FRAME), open, 600)(Math.floor(t / 300), t, 0);

  it('is on the seal’s own ring while it is coiled', () => {
    // #given
    const reach = (ringRadius(sit.seal, 1) / BOUNDARY) * SPOT.size;
    const middle = project(VIEW, FRAME, SPOT.x, 0, SPOT.z);
    // #when
    const point = at(0, 420);
    // #then
    expect(Math.hypot(point.x - middle.x, point.y - middle.y)).toBeCloseTo((reach * FRAME.focal) / VIEW.dist, 0);
  });

  it('is on one line, the start at the left and the end at the right, once it is open', () => {
    // #given
    const strip = stripOf(FRAME);
    // #when
    const points = [0, 150, 300, 450, 600].map((t) => at(1, Math.min(t, 599.99)));
    // #then
    expect(points.map(({ y }) => y)).toEqual(points.map(() => expect.closeTo(strip.breath, 3)));
    expect(points.map(({ x }) => x)).toEqual([0, 0.25, 0.5, 0.75, 1].map((share) => expect.closeTo(strip.left + share * (strip.right - strip.left), 0)));
  });

  it('leaves the ring in turn, the first minute first', () => {
    // #given
    const left = (t: number) => at(0.4, t).k;
    // #then
    expect(left(0)).toBeGreaterThan(left(300));
    expect(left(300)).toBeGreaterThan(left(599));
  });
});

describe('the line of time', () => {
  it('leaves room for the words on every screen', () => {
    for (const [width, height] of [[1440, 900], [1280, 720], [820, 1180], [390, 844], [360, 740]] as const) {
      // #when
      const { left, right, heart, breath } = stripOf(frameOf(width, height));
      // #then
      expect([left > 0, right < width, heart.top > 60, heart.bottom < breath, breath < height * 0.6]).toEqual(Array(5).fill(true));
    }
  });

  it('draws together above the words where a screen is short, in the same proportions', () => {
    // #given
    const phone = frameOf(375, 647);
    const [roomy, tight] = [stripOf(phone), stripOf(phone, 235)];
    const share = ({ heart, breath }: Strip) => (heart.bottom - heart.top) / (breath - heart.top);
    // #then
    expect(tight.breath).toBeLessThan(235 - 18);
    expect(tight.heart.top).toBeGreaterThan(55);
    expect(share(tight)).toBeCloseTo(share(roomy), 6);
    expect(stripOf(phone, 600)).toEqual(roomy);
  });

  it('opens once the camera is down, taking the seal over from the lake', () => {
    // #given
    const { layer, yielded, pass } = uncoiled();
    // #when
    pass(1, { view: { ...VIEW, looked: 0.5 } });
    const sinking = [layer.open, yielded()];
    pass(1);
    const opening = layer.open;
    pass(3);
    // #then
    expect(sinking).toEqual([0, null]);
    expect(opening).toBeGreaterThan(0.2);
    expect(opening).toBeLessThan(0.6);
    expect([layer.open, yielded()]).toEqual([1, 'sit 1']);
  });

  it('is open at once when motion is reduced', () => {
    // #given
    const { layer, pass } = uncoiled();
    // #when
    pass(0.05, { reduced: true });
    // #then
    expect(layer.open).toBe(1);
  });

  it('coils again as the camera leaves, and gives the seal back', () => {
    // #given
    const { layer, yielded, pass } = uncoiled();
    pass(4);
    // #when
    layer.fold();
    pass(0.4);
    const folding = layer.open;
    pass(1);
    // #then
    expect(folding).toBeGreaterThan(0);
    expect(folding).toBeLessThan(1);
    expect([layer.open, yielded()]).toEqual([0, null]);
  });

  it('draws a sit with only a heart, only a breath, or neither', () => {
    // #given
    const made = [{ bpm: () => 60 }, { breaths }, {}, { bpm: () => 60, heartGaps: [[100, 500]] as [number, number][] }];
    for (const over of made) {
      const { layer, pass } = uncoiled(madeSit({ duration: 600, settling: 200, movements: [30], ...over }));
      layer.moment = 300;
      // #then
      expect(() => pass(4)).not.toThrow();
    }
  });

  it('draws nothing where the camera is not looking into it', () => {
    // #given
    const { pass } = uncoiled();
    // #when
    pass(1, { view: viewAt('home', FRAME) });
    // #then
    expect(drawn.calls).not.toContain('stroke');
  });
});
