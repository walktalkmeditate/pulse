// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { frameOf, project, viewAt } from './camera';
import { madeScene } from './made-scene';
import { type Drawn, recordCanvases } from './recording-canvas';
import { Walk } from './walk';

let drawn: Drawn;
let steps: [number, number][];
let arrivals: number;
let walk: Walk;

beforeEach(() => {
  drawn = recordCanvases();
  [steps, arrivals] = [[], 0];
  walk = new Walk({ ring: (x, z) => void steps.push([x, z]), arrived: () => void (arrivals += 1) });
  return () => drawn.restore();
});

function pass(secs: number, frame = frameOf(1440, 900)): void {
  for (let gone = 0; gone < secs - 1e-9; gone += 0.05) {
    walk.over(madeScene({ view: viewAt('arrival', frame), frame, dt: 0.05 }));
  }
}

describe('the pilgrim walking in', () => {
  it('comes from the left to the stone, each step ringing the water', () => {
    // #when
    pass(9);
    const across = steps.map(([x]) => x);
    // #then
    expect(steps.length).toBeGreaterThan(4);
    expect(across).toEqual([...across].sort((a, b) => a - b));
    expect(across[0]).toBeLessThan(-2.5);
    expect(across.at(-1)).toBeLessThan(0);
  });

  it('arrives once, after some seconds, and is gone', () => {
    // #when
    pass(4);
    const early = arrivals;
    pass(3);
    const there = arrivals;
    pass(3);
    drawn.calls.length = 0;
    pass(1);
    // #then
    expect([early, there, arrivals]).toEqual([0, 1, 1]);
    expect(drawn.calls).toEqual([]);
  });

  it('comes into view as soon on a narrow screen, where most of the way in lies off it', () => {
    // #given
    const phone = frameOf(390, 844);
    // #when
    pass(2, phone);
    const [x, z] = steps[0]!;
    // #then
    expect(steps.length).toBeGreaterThan(0);
    expect(project(viewAt('arrival', phone), phone, x, 0, z).x).toBeGreaterThan(-100);
  });

  it('arrives now when hurried, and only once', () => {
    // #given
    pass(2);
    // #when
    walk.hurry();
    walk.hurry();
    drawn.calls.length = 0;
    pass(10);
    // #then
    expect(arrivals).toBe(1);
    expect(drawn.calls).toEqual([]);
  });
});
