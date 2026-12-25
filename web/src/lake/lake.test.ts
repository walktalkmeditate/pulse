// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { viewAt, viewOver } from './camera';
import { createLake, type Lake, type Scene } from './lake';
import { type Drawn, recordCanvases } from './recording-canvas';

let drawn: Drawn;
let lake: Lake;
let tick: ((ms: number) => void) | null;
let ms: number;

function build(reduced = false): void {
  tick = null;
  ms = 0;
  lake = createLake({
    reduced,
    frames: (run) => {
      tick = run;
      return () => {
        tick = null;
      };
    },
  });
  document.body.append(lake.element);
}

function pass(secs: number, every = 1 / 60): void {
  for (let gone = 0; gone < secs - 1e-9; gone += every) {
    ms += every * 1000;
    tick?.(ms);
  }
}

function watching(): Scene[] {
  const scenes: Scene[] = [];
  lake.show({ over: (scene) => scenes.push({ ...scene }) });
  return scenes;
}

beforeEach(() => {
  drawn = recordCanvases();
  build();
});

afterEach(() => {
  lake.destroy();
  lake.element.remove();
  drawn.restore();
});

describe('the lake', () => {
  it('draws without WebGL, and is hidden from screen readers', () => {
    // #when
    pass(0.1);
    // #then
    expect(drawn.calls).toContain('fill');
    expect(lake.element.getAttribute('aria-hidden')).toBe('true');
  });

  it('glides to a place and says when it has arrived', async () => {
    // #given
    const scenes = watching();
    let arrived = false;
    void lake.go('sit', 1).then(() => (arrived = true));
    // #when
    pass(0.5);
    await Promise.resolve();
    const halfway = [arrived, scenes.at(-1)!.view.pitch];
    pass(0.6);
    await Promise.resolve();
    // #then
    expect(halfway[0]).toBe(false);
    expect(halfway[1]).toBeGreaterThan(9);
    expect(halfway[1]).toBeLessThan(89);
    expect(arrived).toBe(true);
    expect(scenes.at(-1)!.view).toEqual(viewAt('sit', scenes.at(-1)!.frame));
  });

  it('turns to a new place from wherever it is, and lets the first go', async () => {
    // #given
    const scenes = watching();
    let first = false;
    void lake.go('sit', 1).then(() => (first = true));
    pass(0.5);
    const before = scenes.at(-1)!.view.pitch;
    // #when
    void lake.go('home', 1);
    pass(1 / 60);
    await Promise.resolve();
    // #then
    expect(first).toBe(true);
    expect(Math.abs(scenes.at(-1)!.view.pitch - before)).toBeLessThan(1);
  });

  it('steps instead of gliding when motion is reduced, and nothing moves by itself', async () => {
    // #given
    lake.destroy();
    build(true);
    const scenes = watching();
    let arrived = false;
    // #when
    void lake.go('sit', 3).then(() => (arrived = true));
    pass(1 / 60);
    await Promise.resolve();
    lake.beat();
    pass(1);
    // #then
    expect(arrived).toBe(true);
    expect(scenes.at(-1)!.rings.at(scenes.at(-1)!.now)).toEqual([]);
    expect(scenes.at(-1)!.now).toBe(scenes[0]!.now);
  });

  it('keeps what was shown until the camera has gone elsewhere', () => {
    // #given
    const seen: string[] = [];
    lake.show({ under: () => void seen.push('before') });
    pass(0.1);
    seen.splice(0);
    // #when
    lake.show({ under: () => void seen.push('after') });
    void lake.go('choose', 1);
    pass(0.5);
    const during = new Set(seen.splice(0));
    pass(0.6);
    seen.splice(0);
    pass(0.1);
    // #then
    expect(during).toEqual(new Set(['before', 'after']));
    expect(new Set(seen)).toEqual(new Set(['after']));
  });

  it('rings the water for a heartbeat only while someone is on the stone', () => {
    // #given
    const scenes = watching();
    void lake.go('home', 0);
    pass(0.1);
    // #when
    lake.beat();
    pass(0.1);
    const empty = scenes.at(-1)!.rings.at(scenes.at(-1)!.now).length;
    void lake.go('arrival', 0);
    pass(0.1);
    lake.beat();
    pass(0.1);
    // #then
    expect([empty, scenes.at(-1)!.rings.at(scenes.at(-1)!.now).length]).toEqual([0, 1]);
  });

  it('lets whoever sits come and go, and beats for nobody', () => {
    // #given
    const scenes = watching();
    lake.seat(false);
    pass(4);
    const gone = scenes.at(-1)!.view.sitter;
    lake.beat();
    pass(0.1);
    const rings = scenes.at(-1)!.rings.at(scenes.at(-1)!.now).length;
    // #when
    lake.seat(true);
    pass(0.4);
    const coming = scenes.at(-1)!.view.sitter;
    pass(4);
    // #then
    expect([gone, rings]).toEqual([0, 0]);
    expect(coming).toBeGreaterThan(0);
    expect(coming).toBeLessThan(1);
    expect(scenes.at(-1)!.view.sitter).toBe(1);
  });

  it('draws nothing under a layer that covers it all', () => {
    // #given
    pass(0.1);
    const before = drawn.calls.length;
    let over = 0;
    // #when
    lake.show({ covers: () => true, over: () => void (over += 1) });
    pass(0.2);
    // #then
    expect(over).toBeGreaterThan(5);
    expect(drawn.calls.slice(before).filter((call) => call === 'fill')).toEqual([]);
  });

  it('draws at most thirty times a second during a sit', async () => {
    // #given
    void lake.go('sit', 0);
    pass(0.1);
    const scenes = watching();
    // #when
    pass(1);
    // #then
    expect(scenes.length).toBeGreaterThanOrEqual(28);
    expect(scenes.length).toBeLessThanOrEqual(31);
  });

  it('stills the water on a device that can’t keep up, but draws it again when the screen turns', () => {
    // #given
    const waterDrawn = () => drawn.calls.filter((call) => call === 'fillRect').length;
    void lake.go('sit', 0);
    pass(3, 0.05);
    const stilled = waterDrawn();
    pass(1, 0.05);
    const later = waterDrawn();
    // #when
    window.innerWidth = 600;
    pass(0.2, 0.05);
    // #then
    expect(later).toBe(stilled);
    expect(waterDrawn()).toBe(stilled + 1);
    window.innerWidth = 1024;
  });

  it('stills the water only once the view has come to rest, and draws it again for each move after', () => {
    // #given
    const waterDrawn = () => drawn.calls.filter((call) => call === 'fillRect').length;
    // #when
    void lake.go('sit', 4);
    pass(3, 0.05);
    const tilting = waterDrawn();
    pass(0.5, 0.05);
    const stillTilting = waterDrawn();
    pass(5, 0.05);
    const stilled = waterDrawn();
    pass(1, 0.05);
    const later = waterDrawn();
    void lake.go('note', 1);
    pass(2, 0.05);
    const risen = waterDrawn();
    // #then
    expect(stillTilting).toBeGreaterThan(tilting);
    expect(later).toBe(stilled);
    expect(risen).toBeGreaterThan(stilled + 10);
  });

  it('draws water that was stilled again in a new theme', () => {
    // #given
    const waterDrawn = () => drawn.calls.filter((call) => call === 'fillRect').length;
    void lake.go('sit', 0);
    pass(4, 0.05);
    const stilled = waterDrawn();
    // #when
    lake.look('light', 'north');
    pass(0.2, 0.05);
    // #then
    expect(waterDrawn()).toBe(stilled + 1);
  });

  it('keeps a shore whose painting was under way while the water’s detail changed', async () => {
    // #given
    const loads: (() => void)[] = [];
    vi.stubGlobal(
      'Image',
      class {
        onload = () => {};
        set src(_: string) {
          loads.push(() => this.onload());
        }
      },
    );
    lake.destroy();
    build();
    const picturesAtHome = () => {
      void lake.go('home', 0);
      pass(0.1);
      const before = drawn.calls.length;
      pass(0.1);
      return drawn.calls.slice(before).filter((call) => call === 'drawImage').length;
    };
    const bare = picturesAtHome();
    // #when
    void lake.go('sit', 0);
    pass(0.1);
    for (const load of loads) load();
    await Promise.resolve();
    await Promise.resolve();
    // #then
    expect(picturesAtHome()).toBeGreaterThan(bare);
    vi.unstubAllGlobals();
  });

  it('draws nothing while it rests, or once it is gone', () => {
    // #given
    const scenes = watching();
    lake.rest(true);
    pass(0.5);
    const resting = scenes.length;
    lake.rest(false);
    pass(0.1);
    const awake = scenes.length;
    // #when
    lake.destroy();
    // #then
    expect([resting, awake > 0, tick]).toEqual([0, true, null]);
  });

  it('comes down over a point of water, stays over it as the screen turns, and goes on from there', async () => {
    // #given
    const scenes = watching();
    const spot = { x: 1.95, z: -0.7, size: 0.6 };
    const there = vi.fn();
    lake.go('home', 0);
    pass(0.1);
    // #when
    void lake.over(() => spot, 2).then(there);
    pass(1);
    const halfway = scenes.at(-1)!.view.looked;
    pass(1.1);
    await Promise.resolve();
    const over = scenes.at(-1)!;
    // #then
    expect(halfway).toBeGreaterThan(0.2);
    expect(halfway).toBeLessThan(0.8);
    expect(there).toHaveBeenCalled();
    expect(over.view).toMatchObject(viewOver(spot, over.frame));
    // #when
    vi.stubGlobal('innerWidth', 500);
    pass(0.1);
    const turned = scenes.at(-1)!;
    vi.unstubAllGlobals();
    // #then
    expect(turned.frame.width).toBe(500);
    expect(turned.view.dist).toBeCloseTo(viewOver(spot, turned.frame).dist, 6);
    // #when
    lake.go('home', 1);
    pass(1.1);
    // #then
    expect(scenes.at(-1)!.view.looked).toBe(0);
  });

  it('opens on an empty, unlit stone when nobody is there yet, and lights it when they are', () => {
    // #given
    const scenes = watching();
    lake.seat(false);
    lake.lantern(false);
    pass(0.02);
    const before = [scenes.at(-1)!.view.sitter, scenes.at(-1)!.lantern];
    // #when
    lake.seat(true);
    lake.lantern(true);
    pass(0.3);
    const lighting = scenes.at(-1)!.lantern;
    pass(5);
    // #then
    expect(before).toEqual([0, 0]);
    expect(lighting).toBeGreaterThan(0);
    expect(lighting).toBeLessThan(1);
    expect([scenes.at(-1)!.view.sitter, scenes.at(-1)!.lantern]).toEqual([1, 1]);
  });

  it('knows how long nobody has touched the page', () => {
    // #given
    const scenes = watching();
    const idle = () => scenes.at(-1)!.idle;
    const move = (x: number, y: number) => window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }));
    const after = (touch: () => void) => {
      pass(2);
      touch();
      pass(0.02);
      return idle() < 0.1;
    };
    move(5, 5);
    // #then
    expect(after(() => window.dispatchEvent(new Event('scroll')))).toBe(true);
    expect(after(() => window.dispatchEvent(new KeyboardEvent('keydown')))).toBe(true);
    expect(after(() => window.dispatchEvent(new MouseEvent('pointerdown')))).toBe(true);
    expect(after(() => move(6, 5))).toBe(true);
    expect(after(() => move(6, 5))).toBe(false);
    pass(3);
    expect(idle()).toBeGreaterThan(4.9);
  });
});
