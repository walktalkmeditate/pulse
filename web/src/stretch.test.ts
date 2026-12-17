import { describe, expect, it } from 'vitest';
import { dragStretch, ringOf, ringStretch, stretchLabels, timeAt } from './stretch';
import type { RingSpan, Scale } from './types';

const RINGS: RingSpan[] = [0, 1, 2, 3].map((i) => ({ radius: 0.39 - i * 0.04, reach: 0.02, from: i * 300, to: (i + 1) * 300 }));

describe('choosing a stretch', () => {
  it('by ring takes that ring, never past the end of the sit', () => {
    // #given
    const lastRing = RINGS[3]!;
    // #when
    const stretch = ringStretch(lastRing, 1080);
    // #then
    expect(stretch).toEqual({ from: 900, to: 1080 });
  });

  it('by ring is never shorter than 30 seconds, reaching back from the end of the sit', () => {
    // #given
    const sliver = { radius: 0.27, reach: 0.02, from: 600, to: 900 };
    // #when
    const stretch = ringStretch(sliver, 601.5);
    // #then
    expect(stretch).toEqual({ from: 571.5, to: 601.5 });
  });

  it('by drag takes the dragged span in either direction', () => {
    // #given
    const forward: [number, number] = [100, 400];
    const backward: [number, number] = [400, 100];
    // #when
    const stretches = [dragStretch(...forward, 1200), dragStretch(...backward, 1200)];
    // #then
    expect(stretches).toEqual([
      { from: 100, to: 400 },
      { from: 100, to: 400 },
    ]);
  });

  it('widens a drag shorter than 30 seconds about its middle, inside the sit', () => {
    // #given
    const short: [number, number][] = [
      [100, 110],
      [2, 10],
      [1195, 1199],
    ];
    // #when
    const stretches = short.map(([a, b]) => dragStretch(a, b, 1200));
    // #then
    expect(stretches).toEqual([
      { from: 90, to: 120 },
      { from: 0, to: 30 },
      { from: 1170, to: 1200 },
    ]);
  });

  it('never runs past either end of the sit', () => {
    // #given
    const wide: [number, number] = [-50, 2000];
    // #when
    const stretch = dragStretch(...wide, 1200);
    // #then
    expect(stretch).toEqual({ from: 0, to: 1200 });
  });

  it('is the whole sit when the sit is shorter than 30 seconds', () => {
    // #given
    const tiny = 20;
    // #when
    const stretch = dragStretch(5, 6, tiny);
    // #then
    expect(stretch).toEqual({ from: 0, to: 20 });
  });
});

describe('the stretch buttons', () => {
  it('are labeled by the minutes each ring holds, the last ending with the sit', () => {
    // #given
    const duration = 1080;
    // #when
    const labels = stretchLabels(RINGS, duration);
    // #then
    expect(labels).toEqual(['0–5', '5–10', '10–15', '15–18']);
  });

  it('never label a ring that holds less than a minute as if it held none', () => {
    // #given
    const rings = RINGS.slice(0, 3);
    // #when
    const labels = stretchLabels(rings, 601.5);
    // #then
    expect(labels).toEqual(['0–5', '5–10', '10–11']);
  });
});

describe('a moment on a picture', () => {
  it('comes from the picture scale', () => {
    // #given
    const scale: Scale = { from: 0, to: 1200, left: 10, right: 990 };
    // #when
    const moments = [timeAt(scale, 10), timeAt(scale, 500), timeAt(scale, 2000)];
    // #then
    expect(moments).toEqual([0, 600, 1200]);
  });

  it('falls in the ring that holds it', () => {
    // #given
    const moments = [0, 299.9, 300, 1199, 5000];
    // #when
    const rings = moments.map((at) => ringOf(RINGS, at));
    // #then
    expect(rings).toEqual([0, 0, 1, 3, 3]);
  });
});
