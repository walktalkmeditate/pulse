// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Drawn, recordCanvases } from './recording-canvas';
import { exampleSeals } from './examples';
import { type Afloat, Floating, MOST_AFLOAT, type Placed, sizeOf } from './floating';
import { frameOf, viewAt, viewOver } from './camera';
import type { Scene } from './lake';
import { LOOKS } from './looks';
import { Rings } from './rings';

let drawn: Drawn;

beforeEach(() => {
  drawn = recordCanvases();
});

afterEach(() => drawn.restore());

function scene(place: 'gather' | 'breath' | 'home' | 'note', dt = 1 / 60, reduced = false, frame = frameOf(1440, 900)): Scene {
  return {
    pen: document.createElement('canvas').getContext('2d')!,
    density: 1,
    view: viewAt(place, frame),
    frame,
    look: LOOKS.dark,
    now: 1,
    dt,
    reduced,
    rings: new Rings(),
    waves: [],
    stir: 0,
    breath: 0.5,
  };
}

const sits = (n: number, minutes = 20): Afloat[] => {
  const { seal } = exampleSeals()[0]!;
  return Array.from({ length: n }, (_, i) => ({ id: `sit ${n - i}`, seal: { ...seal, caption: { ...seal.caption, minutes } } }));
};

function floated(seals: Afloat[]): { floating: Floating; placed: () => Placed[]; pass: (secs: number, reduced?: boolean) => void } {
  const floating = new Floating(() => '#a8d8d0');
  floating.set(seals);
  const pass = (secs: number, reduced = false) => {
    for (let gone = 0; gone < secs; gone += 0.1) floating.under(scene('home', 0.1, reduced));
  };
  pass(0.1);
  return { floating, placed: () => floating.placed(), pass };
}

/** The share of the smaller of two seals that lies under the other, by a grid of points. */
function overlap(a: Placed, b: Placed): number {
  const inside = (p: Placed, x: number, y: number) => ((x - p.x) / p.rx) ** 2 + ((y - p.y) / p.ry) ** 2 <= 1;
  const small = a.rx * a.ry < b.rx * b.ry ? a : b;
  const large = small === a ? b : a;
  let [all, shared] = [0, 0];
  for (let i = -20; i <= 20; i += 1) {
    for (let j = -20; j <= 20; j += 1) {
      const [x, y] = [small.x + (small.rx * i) / 20, small.y + (small.ry * j) / 20];
      if (!inside(small, x, y)) continue;
      all += 1;
      if (inside(large, x, y)) shared += 1;
    }
  }
  return shared / all;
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

  it('have the newest nearest, on either side of the stone', () => {
    // #given
    const { placed } = floated(sits(14));
    // #when
    const [newest, next, ...older] = placed();
    // #then
    expect(newest!.id).toBe('sit 14');
    expect(newest!.x).toBeLessThan(next!.x);
    for (const { y } of older) expect(y).toBeLessThan(newest!.y);
  });

  it('don’t lie over each other', () => {
    for (const frame of [frameOf(1440, 900), frameOf(390, 844)]) {
      // #given
      const { floating, placed } = floated(sits(14, 25));
      floating.under(scene('home', 0.1, false, frame));
      const seals = placed();
      // #when
      const most = Math.max(...seals.flatMap((a, i) => seals.slice(i + 1).map((b) => overlap(a, b))));
      // #then
      expect(seals.filter(({ x }) => x > 0 && x < frame.width)).toHaveLength(14);
      expect(most).toBeLessThan(1 / 3);
    }
  });

  it('make room for the one just kept, which leaves the stone for the nearest place', () => {
    // #given
    const { floating, placed, pass } = floated(sits(14));
    const before = placed();
    // #when
    floating.set(sits(15), 'sit 15');
    floating.under(scene('note', 0.01));
    const [kept, ...unseen] = placed();
    pass(12);
    const after = placed();
    // #then
    const { view, frame } = scene('note');
    expect(kept!.x).toBeCloseTo(view.cx * frame.width, -1);
    expect(kept!.id).toBe('sit 15');
    expect(unseen).toEqual([]);
    expect(after.map(({ id }) => id)).toEqual(['sit 15', ...before.slice(0, 13).map(({ id }) => id)]);
    after.forEach((pad, i) => expect(Math.abs(pad.x - before[i]!.x)).toBeLessThan(25));
  });

  it('step to their places at once with reduced motion', () => {
    // #given
    const { floating, placed, pass } = floated(sits(3));
    const before = placed();
    // #when
    floating.set(sits(4), 'sit 4');
    pass(0.1, true);
    // #then
    expect(Math.abs(placed()[0]!.x - before[0]!.x)).toBeLessThan(25);
  });

  it('are larger for a longer sit, up to forty-five minutes', () => {
    // #given
    const sizes = [5, 20, 45, 90].map(sizeOf);
    // #then
    expect(sizes[0]).toBeLessThan(sizes[1]!);
    expect(sizes[1]).toBeLessThan(sizes[2]!);
    expect(sizes[2]).toBe(sizes[3]);
  });

  describe('looked into', () => {
    const over = (floating: Floating, id: string, looked = 1, dt = 0.1): Scene => {
      const from = scene('home', dt);
      return { ...from, view: { ...viewOver(floating.spotOf(id)(from.frame), from.frame), looked } };
    };
    /** What each stroke's strength was, newest seal first. */
    const strengths = (floating: Floating, looking: Scene) => {
      const seen = new Set<string>();
      const { pen } = looking;
      Object.defineProperty(pen, 'strokeStyle', { set: (style: string) => seen.add(style), configurable: true });
      floating.under(looking);
      return [...seen].map((style) => Number(style.split(',').at(-1)!.replace(')', '')));
    };

    it('stay whole while the others fade', () => {
      // #given
      const { floating } = floated(sits(4));
      const [, second] = sits(4);
      floating.look(second!);
      // #when
      const strong = strengths(floating, over(floating, second!.id));
      // #then
      expect(strong.filter((strength) => strength > 0)).toEqual([1]);
    });

    it('are given their own place on the water, on any screen', () => {
      // #given
      const { floating } = floated(sits(3));
      const [wide, narrow] = [frameOf(1440, 900), frameOf(390, 844)].map((frame) => floating.spotOf('sit 1')(frame));
      const now = floating.at('sit 1', scene('home'))!;
      // #then
      expect(Math.abs(narrow!.x)).toBeLessThan(Math.abs(wide!.x));
      expect(narrow!.z).toBe(wide!.z);
      expect(Math.hypot(now.x - wide!.x, now.z - wide!.z)).toBeLessThan(0.1);
    });

    it('come up near the far shore when they are too old to float, and go again', () => {
      // #given
      const [old] = sits(1);
      const { floating } = floated(sits(20).slice(0, 14));
      // #when
      floating.look(old!);
      floating.under(over(floating, old!.id));
      const here = floating.at(old!.id, scene('home'));
      floating.set(sits(20).slice(0, 14));
      floating.under(over(floating, old!.id, 0.5));
      const leaving = floating.at(old!.id, scene('home'));
      floating.under(scene('home'));
      // #then
      expect(here!.z).toBeLessThan(-9);
      expect(leaving).not.toBeNull();
      expect(floating.at(old!.id, scene('home'))).toBeNull();
      expect(floating.afloat.map(({ id }) => id)).not.toContain(old!.id);
    });

    it('are left to whoever draws them, one frame at a time', () => {
      // #given
      const { floating } = floated(sits(1));
      floating.look(sits(1)[0]!);
      // #when
      floating.yielded = 'sit 1';
      const yielded = strengths(floating, over(floating, 'sit 1'));
      const after = strengths(floating, over(floating, 'sit 1'));
      // #then
      expect([yielded, after]).toEqual([[], [1]]);
    });
  });
});
