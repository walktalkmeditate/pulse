import { describe, expect, it } from 'vitest';
import { between, frameOf, mixViews, onWater, type Place, project, smooth, swoop, viewAt, viewOver } from './camera';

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

  it('looks down on a seal wherever it floats, and shows the whole of it on every screen', () => {
    const spots = [{ x: -1.9, z: 0.55, size: 0.82 }, { x: 1.4, z: -11, size: 0.5 }];
    for (const [width, height] of SCREENS) {
      for (const spot of spots) {
        // #given
        const frame = frameOf(width, height);
        const view = viewOver(spot, frame);
        // #when
        const middle = project(view, frame, spot.x, 0, spot.z);
        const right = project(view, frame, spot.x + spot.size, 0, spot.z).x;
        const top = project(view, frame, spot.x, 0, spot.z - spot.size).y;
        // #then
        expect(middle.x).toBeCloseTo(width / 2, 0);
        expect(right).toBeLessThan(width);
        expect(top).toBeGreaterThan(0);
        expect(right - middle.x).toBeGreaterThan(width * 0.1);
      }
    }
  });

  it('turns before it sinks to a seal, and rises from it before it turns back', () => {
    // #given
    const frame = frameOf(1440, 900);
    const [home, seal] = [viewAt('home', frame), viewOver({ x: 1.95, z: -0.7, size: 0.6 }, frame)];
    const share = (from: number, to: number, now: number) => (now - from) / (to - from);
    // #when
    const [down, up] = [swoop(home, seal, 0.5), swoop(seal, home, 0.5)];
    // #then
    expect(share(home.pitch, seal.pitch, down.pitch)).toBeGreaterThan(share(home.dist, seal.dist, down.dist) + 0.1);
    expect(share(seal.pitch, home.pitch, up.pitch)).toBeLessThan(share(seal.dist, home.dist, up.dist) - 0.1);
    expect([swoop(home, seal, 0), swoop(home, seal, 1)]).toEqual([home, seal]);
    expect([swoop(seal, home, 0), swoop(seal, home, 1)]).toEqual([seal, home]);
  });

  it('eases between places that look at no seal as it always has', () => {
    // #given
    const frame = frameOf(1440, 900);
    const [from, to] = [viewAt('home', frame), viewAt('choose', frame)];
    // #then
    expect(swoop(from, to, 0.3)).toEqual(mixViews(from, to, smooth(0.3)));
  });
});
