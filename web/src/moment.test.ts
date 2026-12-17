import { describe, expect, it } from 'vitest';
import { breathLine, breathNear, heartAt, heartLine, locate, timeText } from './moment';
import type { Breath, RingSpan } from './types';

const TOP = -Math.PI / 2;
const RINGS: RingSpan[] = [
  { radius: 0.392, reach: 0.0215, from: 0, to: 300 },
  { radius: 0.349, reach: 0.0215, from: 300, to: 600 },
];

function on(radius: number, angle: number): { x: number; y: number } {
  return { x: 0.5 + radius * Math.cos(angle), y: 0.5 + radius * Math.sin(angle) };
}

function breath(start: number, inhale: number, exhale: number | null = 4, inStep = false): Breath {
  return { start, inhale, exhale, inStep };
}

describe('a point on the seal', () => {
  it('names the ring it is on and the moment, clockwise from the start', () => {
    // #given
    const quarterPast = on(0.349, 0);
    // #when
    const moment = locate(quarterPast, RINGS, TOP);
    // #then
    expect(moment?.ring).toBe(1);
    expect(moment?.at).toBeCloseTo(375, 6);
  });

  it('counts as on a ring anywhere within its reach', () => {
    // #given
    const between = on(0.37, TOP + 0.1);
    // #when
    const moment = locate(between, RINGS, TOP);
    // #then
    expect(moment?.ring).toBe(1);
  });

  it('is on no ring inside the rings', () => {
    // #given
    const inside = on(0.2, 1);
    // #when
    const moment = locate(inside, RINGS, TOP);
    // #then
    expect(moment).toBeNull();
  });
});

describe('the breath under the pointer', () => {
  it('is the one whose dash is nearest in time', () => {
    // #given
    const breaths = [breath(10, 3), breath(18, 3), breath(320, 3)];
    // #when
    const near = breathNear(breaths, RINGS[0]!, 15);
    const inside = breathNear(breaths, RINGS[0]!, 19);
    // #then
    expect(near?.start).toBe(10);
    expect(inside?.start).toBe(18);
  });

  it('is none on a ring without breaths', () => {
    // #given
    const breaths = [breath(10, 3)];
    // #when
    const near = breathNear(breaths, RINGS[1]!, 350);
    // #then
    expect(near).toBeNull();
  });
});

describe('the quiet line under a picture', () => {
  it('reads a breath as when it began, its inhale, its exhale and whether it was in step', () => {
    // #given
    const inStep = breath(401.7, 3.42, 4.66, true);
    // #when
    const line = breathLine(inStep);
    // #then
    expect(line).toBe('6:41 · in 3.4 s · out 4.7 s · in step');
  });

  it('leaves off what is not known or not so', () => {
    // #given
    const last = breath(401.7, 3.42, null, false);
    // #when
    const line = breathLine(last);
    // #then
    expect(line).toBe('6:41 · in 3.4 s');
  });

  it('reads the heart as the moment and its rate', () => {
    // #given
    const at = 401.7;
    // #when
    const line = heartLine(at, 62.4);
    // #then
    expect(line).toBe('6:41 · 62 bpm');
  });

  it('writes times from the start of the sit, with hours past an hour', () => {
    // #given
    const times = [0, 59.9, 401.7, 3999];
    // #when
    const written = times.map(timeText);
    // #then
    expect(written).toEqual(['0:00', '0:59', '6:41', '1:06:39']);
  });

  it('finds the heart rate within two seconds of a moment, or none', () => {
    // #given
    const heart: [number, number][] = [
      [100, 60],
      [101, 61],
      [110, 70],
    ];
    // #when
    const near = heartAt(heart, 101.4);
    const far = heartAt(heart, 105.5);
    // #then
    expect(near).toBe(61);
    expect(far).toBeNull();
  });
});
