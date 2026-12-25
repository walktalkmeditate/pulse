// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { frameOf, viewAt } from './lake/camera';
import type { Layer, Scene } from './lake/lake';
import { LOOKS } from './lake/looks';
import { type Drawn, recordCanvases } from './lake/recording-canvas';
import { Rings } from './lake/rings';
import { hourAngle, Minute, MinutePage } from './minute';

describe('one minute of breaths', () => {
  it('starts with the first breath', () => {
    // #given
    const minute = new Minute();
    // #when
    const before = minute.at(100);
    minute.press(130);
    // #then
    expect(before).toEqual({ secs: 0, holds: [], done: false });
    expect(minute.at(135)).toEqual({ secs: 5, holds: [[0, null]], done: false });
  });

  it('keeps each breath from its press to its release', () => {
    // #given
    const minute = new Minute();
    // #when
    minute.press(10);
    minute.release(13);
    minute.press(17);
    minute.release(21);
    // #then
    expect(minute.at(25).holds).toEqual([
      [0, 3],
      [7, 11],
    ]);
  });

  it('takes a key that repeats as one breath', () => {
    // #given
    const minute = new Minute();
    // #when
    for (const now of [0, 0.5, 0.6, 0.7]) minute.press(now);
    minute.release(2);
    minute.release(3);
    // #then
    expect(minute.at(4).holds).toEqual([[0, 2]]);
  });

  it('ends at sixty seconds, with a breath still held', () => {
    // #given
    const minute = new Minute();
    minute.press(0);
    minute.release(4);
    minute.press(57);
    // #when
    const after = minute.at(75);
    minute.release(80);
    minute.press(81);
    // #then
    expect(after).toEqual({
      secs: 60,
      holds: [
        [0, 4],
        [57, 60],
      ],
      done: true,
    });
    expect(minute.at(90)).toEqual(after);
  });

  it('opens where the hour hand is, as a seal does', () => {
    // #then
    expect(hourAngle(new Date(2026, 11, 20, 6, 40))).toBeCloseTo(1.9199, 4);
    expect(hourAngle(new Date(2026, 11, 20, 15, 0))).toBeCloseTo(0, 9);
  });
});

describe('the minute’s page', () => {
  let drawn: Drawn;
  let page: MinutePage;
  let layers: Layer[];
  let now: number;
  let did: string[];

  beforeEach(() => {
    drawn = recordCanvases();
    now = 50;
    did = [];
    layers = [];
    page = new MinutePage({
      lake: {
        go: (place) => {
          did.push(`go ${place}`);
          return Promise.resolve();
        },
        show: (...shown) => {
          layers = shown;
        },
        seat: () => {},
        ring: (_x, _z, kind) => void did.push(kind),
        breathe: () => {},
      },
      ink: () => '#a8d8d0',
      bell: () => void did.push('bowl'),
      keyboard: true,
      home: () => void did.push('home'),
      now: () => now,
      today: () => new Date(2026, 11, 24, 7, 0),
    });
    document.body.replaceChildren(page.element);
    page.enter();
  });

  afterEach(() => {
    page.leave();
    drawn.restore();
  });

  const said = () => [...page.element.querySelectorAll('[aria-live] p')].map((p) => p.textContent);
  const key = (type: string, name: string, repeat = false) => {
    const event = new KeyboardEvent(type, { key: name, repeat, bubbles: true, cancelable: true });
    dispatchEvent(event);
    return event;
  };
  const pointer = (type: string, on: EventTarget) => on.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
  const pass = (secs: number) => {
    now += secs;
    const frame = frameOf(1440, 900);
    const scene = {
      pen: document.createElement('canvas').getContext('2d')!,
      view: viewAt('minute', frame),
      frame,
      look: LOOKS.dark,
      now,
      dt: 0,
      rings: new Rings(),
    } as unknown as Scene;
    for (const layer of layers) {
      layer.under?.(scene);
      layer.over?.(scene);
    }
  };
  const breathe = (times: number) => {
    for (let i = 0; i < times; i += 1) {
      pointer('pointerdown', page.element);
      pass(2);
      pointer('pointerup', window);
      pass(2);
    }
  };

  it('says how, and rings as the first breath begins', () => {
    // #given
    const asked = said();
    // #when
    breathe(1);
    // #then
    expect(asked).toEqual([
      'Hold anywhere as you breathe in, and let go as you breathe out.',
      'The minute starts with your first breath. The space bar works too.',
    ]);
    expect(did).toEqual(['go minute', 'bell', 'bowl']);
    expect(said()).toEqual(['', '']);
  });

  it('counts the breaths once the minute is over', () => {
    // #when
    breathe(7);
    pass(60);
    // #then
    expect(said()[0]).toBe('One minute, seven breaths.');
    expect(said()[1]).toContain('With a strap');
    expect(did.filter((what) => what === 'bowl')).toHaveLength(2);
    expect(page.element.querySelector<HTMLElement>('button.go')!.hidden).toBe(false);
  });

  it('can be breathed with the space bar, which doesn’t scroll the page', () => {
    // #when
    const down = key('keydown', ' ');
    key('keydown', ' ', true);
    pass(3);
    key('keyup', ' ');
    pass(60);
    // #then
    expect(down.defaultPrevented).toBe(true);
    expect(said()[0]).toBe('One minute, one breath.');
  });

  it('leaves the space bar to a button or link that has the focus', () => {
    // #given
    const button = document.createElement('button');
    document.body.append(button);
    // #when
    const down = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    const up = new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true });
    button.dispatchEvent(down);
    button.dispatchEvent(up);
    pass(1);
    // #then
    expect([down.defaultPrevented, up.defaultPrevented, did]).toEqual([false, false, ['go minute']]);
  });

  it('lets go when the window loses focus', () => {
    // #given
    pointer('pointerdown', page.element);
    pass(2);
    // #when
    dispatchEvent(new Event('blur'));
    pass(1);
    pointer('pointerdown', page.element);
    pass(60);
    // #then
    expect(said()[0]).toBe('One minute, two breaths.');
  });

  it('doesn’t take a press on a button or link for a breath', () => {
    // #when
    pointer('pointerdown', page.element.querySelector('a')!);
    pass(1);
    // #then
    expect(did).toEqual(['go minute']);
  });

  it('begins again without what came before', () => {
    // #given
    breathe(3);
    pass(60);
    // #when
    page.element.querySelector<HTMLElement>('button.go')!.click();
    const asked = said()[0];
    breathe(1);
    pass(60);
    // #then
    expect(asked).toContain('Hold anywhere');
    expect(said()[0]).toBe('One minute, one breath.');
  });

  it('goes home on Escape, and keeps nothing', () => {
    // #given
    const kept = vi.spyOn(Storage.prototype, 'setItem');
    breathe(2);
    // #when
    key('keydown', 'Escape');
    // #then
    expect(did.at(-1)).toBe('home');
    expect(kept).not.toHaveBeenCalled();
    kept.mockRestore();
  });
});
