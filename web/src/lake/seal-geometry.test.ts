import { beforeAll, describe, expect, it } from 'vitest';
import { loadRealCore } from '../real-core';
import type { Opened } from '../types';
import { exampleSit, sealPicture } from '../wasm';
import { ringRadius, sealUntil } from './seal-geometry';

let sit: Opened;

beforeAll(() => {
  loadRealCore();
  sit = exampleSit();
});

describe('the seal on the water', () => {
  it('has the rings and dashes the core draws', () => {
    // #given
    const drawn = [...sealPicture(sit.seal, 'dark').matchAll(/stroke-width="([\d.]+)"/g)].map((match) => Number(match[1]));
    // #when
    const { dashes } = sealUntil(sit.seal, sit.reading.duration);
    const strangers = dashes.filter((dash) => !drawn.some((width) => Math.abs(width - dash.width) < 1e-4));
    // #then
    expect(dashes).toHaveLength(sit.seal.marks.length);
    expect(strangers).toEqual([]);
    sit.rings.forEach((ring, n) => expect(ringRadius(sit.seal, n)).toBeCloseTo(ring.radius, 9));
  });

  it('is written only as far as the sit has come', () => {
    // #given
    const at = sit.seal.marks[20]!.start + 1;
    // #when
    const { dashes, settling, movements } = sealUntil(sit.seal, at);
    // #then
    expect(dashes).toHaveLength(21);
    expect(dashes.every((dash) => dash.radius === ringRadius(sit.seal, 0))).toBe(true);
    expect(dashes[20]!.to).toBeLessThan(sealUntil(sit.seal, at + 5).dashes[20]!.to);
    expect([settling, movements]).toEqual([null, []]);
  });

  it('marks where the heart settled and where the sitter moved once each has happened', () => {
    // #given
    const settled = sit.seal.settling!;
    const moved = sit.seal.movements[0]!;
    // #then
    expect(sealUntil(sit.seal, settled - 1).settling).toBeNull();
    expect(sealUntil(sit.seal, settled + 60).settling?.drawn).toBe(1);
    expect(sealUntil(sit.seal, moved - 1).movements).toHaveLength(0);
    expect(sealUntil(sit.seal, moved + 1).movements).toHaveLength(1);
  });
});
