import { describe, expect, it } from 'vitest';
import { between, frameOf, mixViews, onWater, type Place, project, viewAt } from './camera';

const SCREENS = [
  [1440, 900],
  [1280, 720],
  [820, 1180],
  [390, 844],
  [360, 740],
] as const;

describe('the lake’s camera', () => {
  it('finds the point of water under a point on the screen, at every place', () => {
    for (const place of ['arrival', 'bell', 'breath', 'gather', 'home', 'sit'] as Place[]) {
      // #given
      const frame = frameOf(1440, 900);
      const view = { ...viewAt(place, frame), tx: 0.3, tz: -0.2 };
      const seen = project(view, frame, 0.8, 0, -0.6);
      // #when
      const found = onWater(view, frame, seen.x, seen.y)!;
      // #then
      expect(found.x).toBeCloseTo(0.8, 6);
      expect(found.z).toBeCloseTo(-0.6, 6);
    }
  });

  it('finds no water above the horizon', () => {
    // #given
    const frame = frameOf(1440, 900);
    // #then
    expect(onWater(viewAt('arrival', frame), frame, 700, 100)).toBeNull();
  });

  it('keeps the seal and its corona on every screen, seen from above', () => {
    for (const [width, height] of SCREENS) {
      // #given
      const frame = frameOf(width, height);
      const view = viewAt('sit', frame);
      // #when
      const [left, right, top, bottom] = [
        project(view, frame, -1.3, 0, 0).x,
        project(view, frame, 1.3, 0, 0).x,
        project(view, frame, 0, 0, -1.3).y,
        project(view, frame, 0, 0, 1.3).y,
      ];
      // #then
      expect([left >= 0, right <= width, top >= 0, bottom <= height], `${width}×${height}`).toEqual([true, true, true, true]);
    }
  });

  it('puts the seal above the words on a screen taller than it is wide, and beside them on a wide one', () => {
    // #given
    const wide = frameOf(1440, 900);
    const tall = frameOf(820, 1180);
    // #then
    expect(viewAt('breath', wide).cx).toBeGreaterThan(0.6);
    expect(viewAt('breath', tall).cx).toBe(0.5);
    expect(viewAt('breath', tall).cy).toBeLessThan(0.4);
  });

  it('arrives exactly, and never passes beyond where it is going', () => {
    // #given
    const frame = frameOf(1440, 900);
    const [from, to] = [viewAt('arrival', frame), viewAt('sit', frame)];
    // #when
    const pitches = [0, 0.25, 0.5, 0.75, 1].map((k) => mixViews(from, to, k).pitch);
    // #then
    expect(mixViews(from, to, 0)).toEqual(from);
    expect(mixViews(from, to, 1)).toEqual(to);
    expect(pitches).toEqual([...pitches].sort((a, b) => a - b));
  });

  it('rests at each place before leaving it as the page scrolls', () => {
    // #given
    const frame = frameOf(1440, 900);
    // #then
    expect(between({ from: 'arrival', to: 'bell', at: 0.1 }, frame, false)).toEqual(viewAt('arrival', frame));
    expect(between({ from: 'arrival', to: 'bell', at: 0.9 }, frame, false)).toEqual(viewAt('bell', frame));
  });

  it('steps between places instead of gliding when motion is reduced', () => {
    // #given
    const frame = frameOf(1440, 900);
    // #then
    expect(between({ from: 'arrival', to: 'bell', at: 0.4 }, frame, true)).toEqual(viewAt('arrival', frame));
    expect(between({ from: 'arrival', to: 'bell', at: 0.6 }, frame, true)).toEqual(viewAt('bell', frame));
  });
});
