// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { EVERY_MARK, keyLines, type Marks, marksOf, sealKey } from './key';
import type { Opened } from './types';

const SIT: Marks = {
  ringSecs: 300,
  rings: 9,
  breath: true,
  solid: false,
  heart: true,
  inStep: true,
  settled: true,
  moved: true,
  practice: 'metta',
};

function texts(marks: Marks): string[] {
  return keyLines(marks).map((line) => line.text);
}

describe('the seal key', () => {
  it('gives every line on the first visit', () => {
    // #given
    const marks = EVERY_MARK;
    // #when
    const lines = texts(marks);
    // #then
    expect(lines).toEqual([
      'A ring for every five minutes, from the outside in.',
      'A dash for every in-breath; the gap after it is the out-breath.',
      'Heavier rings where your heart beat faster.',
      'Bold where your heart and breath moved together.',
      'A line where your heart settled.',
      'A dot where you moved.',
      'The gap is where the hour hand was when you began. The ink is your practice’s color.',
    ]);
  });

  it('counts a sit’s own rings, in words, at their own length', () => {
    // #given
    const sits = [SIT, { ...SIT, rings: 1 }, { ...SIT, ringSecs: 600, rings: 7 }, { ...SIT, ringSecs: 2700, rings: 12 }];
    // #when
    const first = sits.map((marks) => texts(marks)[0]);
    // #then
    expect(first).toEqual([
      'A ring for every five minutes, from the outside in: nine here.',
      'A ring for every five minutes, from the outside in: one here.',
      'A ring for every ten minutes, from the outside in: seven here.',
      'A ring for every 45 minutes, from the outside in: twelve here.',
    ]);
  });

  it('names the sit’s practice in its last line', () => {
    // #given
    const marks = SIT;
    // #when
    const last = texts(marks).at(-1);
    // #then
    expect(last).toBe('The gap is where the hour hand was when you began. The ink is metta’s color.');
  });

  it('leaves out marks the sit doesn’t have', () => {
    // #given
    const quiet = { ...SIT, inStep: false, settled: false, moved: false };
    // #when
    const lines = texts(quiet);
    // #then
    expect(lines).toEqual([
      'A ring for every five minutes, from the outside in: nine here.',
      'A dash for every in-breath; the gap after it is the out-breath.',
      'Heavier rings where your heart beat faster.',
      'The gap is where the hour hand was when you began. The ink is metta’s color.',
    ]);
  });

  it('says a seal without breath is drawn in solid rings of the heart', () => {
    // #given
    const heartOnly = { ...SIT, breath: false, solid: true, inStep: false };
    // #when
    const lines = texts(heartOnly);
    // #then
    expect(lines.slice(1, 3)).toEqual([
      'No breath was recorded, so each ring is a solid line, heavier where your heart beat faster.',
      'A line where your heart settled.',
    ]);
  });

  it('gives a breath seal without heartbeats no line about weight', () => {
    // #given
    const breathOnly = { ...SIT, heart: false, inStep: false, settled: false };
    // #when
    const lines = texts(breathOnly);
    // #then
    expect(lines.slice(1, 3)).toEqual([
      'A dash for every in-breath; the gap after it is the out-breath.',
      'A dot where you moved.',
    ]);
  });

  it('says a seal with no marks is only outlines, and why', () => {
    // #given
    const empty = { ...SIT, breath: false, solid: false, heart: false, inStep: false, settled: false, moved: false };
    const heartButNoFullBreath = { ...empty, heart: true };
    // #when
    const lines = [texts(empty)[1], texts(heartButNoFullBreath)[1]];
    // #then
    expect(lines).toEqual([
      'No heartbeat or full breath was recorded, so only the rings’ outlines are drawn.',
      'No full breath was recorded, so only the rings’ outlines are drawn.',
    ]);
  });

  it('reads the marks from the seal it describes', () => {
    // #given
    const opened = {
      summary: { practice: 'zazen' },
      rings: [{}, {}, {}, {}],
      seal: { ringSecs: 300, marks: [{ stroke: 'breath' }, { stroke: 'inStep' }], settling: null, movements: [42] },
      reading: { beats: [{}] },
    } as unknown as Opened;
    // #when
    const marks = marksOf(opened);
    // #then
    expect(marks).toEqual({
      ringSecs: 300,
      rings: 4,
      breath: true,
      solid: false,
      heart: true,
      inStep: true,
      settled: false,
      moved: true,
      practice: 'zazen',
    });
  });

  it('claims no mark the seal doesn’t draw, as for a sit stopped before its first full breath', () => {
    // #given
    const opened = {
      summary: { practice: 'zazen' },
      rings: [{}],
      seal: { ringSecs: 300, marks: [], settling: null, movements: [] },
      reading: { ringSecs: 300, breaths: [{}], beats: [{}], inStep: [[1, 2]], settling: 5, movements: [[3, 4]] },
    } as unknown as Opened;
    // #when
    const lines = keyLines(marksOf(opened)).map((line) => line.text);
    // #then
    expect(lines).toEqual([
      'A ring for every five minutes, from the outside in: one here.',
      'No full breath was recorded, so only the rings’ outlines are drawn.',
      'The gap is where the hour hand was when you began. The ink is zazen’s color.',
    ]);
  });

  it('folds the lines away under its title, each beside its mark', () => {
    // #given
    const lines = keyLines(SIT);
    // #when
    const key = sealKey(lines, 'How to read this seal');
    // #then
    expect(key.tagName).toBe('DETAILS');
    expect(key.hasAttribute('open')).toBe(false);
    expect(key.querySelector('summary')?.textContent).toBe('How to read this seal');
    expect([...key.querySelectorAll('li')].map((item) => [item.querySelector('svg') !== null, item.textContent])).toEqual(
      lines.map((line) => [true, line.text]),
    );
  });
});
