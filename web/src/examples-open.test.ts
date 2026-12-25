import { beforeAll, describe, expect, it } from 'vitest';
import { exampleSeals } from './lake/examples';
import { loadRealCore } from './real-core';
import { openExample } from './wasm';

describe('the examples on the lake', () => {
  beforeAll(loadRealCore);

  it('open as the very sits whose seals float there', () => {
    exampleSeals().forEach(({ seal }, i) => {
      // #when
      const { seal: opened, reading } = openExample(i + 1);
      // #then
      expect([opened.practice, opened.caption.startedAt, opened.caption.minutes]).toEqual([
        seal.practice,
        seal.caption.startedAt,
        seal.caption.minutes,
      ]);
      expect(opened.marks.map(({ start }) => Number(start.toFixed(1)))).toEqual(seal.marks.map(({ start }) => expect.closeTo(start, 0)));
      expect(opened.movements).toHaveLength(seal.movements.length);
      expect(reading.beats.length).toBeGreaterThan(500);
    });
  });
});
