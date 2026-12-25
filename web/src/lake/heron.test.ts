// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { frameOf, type Place, viewAt } from './camera';
import { Heron } from './heron';
import { madeScene } from './made-scene';
import { type Drawn, recordCanvases } from './recording-canvas';
import { Rings } from './rings';

const STEP = 0.05;
const FLYING = 'rotate';

let drawn: Drawn;
let heron: Heron;
let rings: Rings;
let idle: number;
let now: number;

beforeEach(() => {
  drawn = recordCanvases();
  [heron, rings, idle, now] = [new Heron(), new Rings(), 0, 0];
  return () => drawn.restore();
});

/** Lets `secs` pass with nobody touching the page, and says what was drawn in them. */
function pass(secs: number, place: Place = 'home', reduced = false): string[] {
  drawn.calls.length = 0;
  const frame = frameOf(1440, 900);
  for (let gone = 0; gone < secs - 1e-9; gone += STEP) {
    idle += STEP;
    if (!reduced) now += STEP;
    heron.under(madeScene({ view: viewAt(place, frame), frame, rings, idle, now, dt: STEP, reduced }));
  }
  return [...drawn.calls];
}

const touch = () => {
  idle = 0;
};

describe('the heron', () => {
  it('comes once nobody has touched the page for a minute, flies in and stands', () => {
    // #when
    const before = pass(59);
    const coming = pass(4);
    pass(4);
    const standing = pass(3);
    // #then
    expect(before).toEqual([]);
    expect(coming).toContain(FLYING);
    expect(standing.length).toBeGreaterThan(0);
    expect(standing).not.toContain(FLYING);
  });

  it('rings the water once as it lands', () => {
    // #when
    pass(64);
    const flying = rings.at(now).length;
    pass(3);
    const landed = rings.at(now).length;
    pass(10);
    // #then
    expect([flying, landed, rings.at(now).length]).toEqual([0, 1, 0]);
  });

  it('flies when the page is touched, and takes another minute to come back', () => {
    // #given
    pass(75);
    // #when
    touch();
    const leaving = pass(2);
    pass(4);
    const gone = pass(50);
    const back = pass(8);
    // #then
    expect(leaving).toContain(FLYING);
    expect(gone).toEqual([]);
    expect(back).toContain(FLYING);
  });

  it('turns away when touched while it is still coming', () => {
    // #given
    pass(62);
    // #when
    touch();
    pass(6);
    // #then
    expect(pass(20)).toEqual([]);
    expect(rings.at(now)).toEqual([]);
  });

  it('never comes while the camera looks down, or where a sit begins', () => {
    for (const place of ['breath', 'choose', 'sit', 'minute'] as const) {
      // #given
      idle = 0;
      // #then
      expect(pass(90, place)).toEqual([]);
    }
  });

  it('leaves when the camera goes where a sit begins', () => {
    // #given
    pass(75);
    // #when
    const leaving = pass(2, 'choose');
    pass(4, 'choose');
    // #then
    expect(leaving).toContain(FLYING);
    expect(pass(5, 'choose')).toEqual([]);
  });

  it('is not found where it was left when the lake was elsewhere in between', () => {
    // #given
    pass(75);
    touch();
    pass(1);
    // #when
    now += 20;
    // #then
    expect(pass(2)).toEqual([]);
  });

  it('fades in and out where it stands when motion is reduced, and never flies', () => {
    // #given
    const coming = pass(75, 'home', true);
    // #when
    touch();
    const leaving = pass(3, 'home', true);
    // #then
    expect(coming.length).toBeGreaterThan(0);
    expect([...coming, ...leaving]).not.toContain(FLYING);
    expect(pass(5, 'home', true)).toEqual([]);
    expect(rings.at(now)).toEqual([]);
  });
});
