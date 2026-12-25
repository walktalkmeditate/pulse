import { describe, expect, it } from 'vitest';
import { heartCurve } from './heart-curve';
import { type Made, madeSit } from './made-sit';
import { exampleWords, lookWords, momentWords } from './sit-words';

const TODAY = new Date('2026-12-24T12:00:00Z');
const breaths = Array.from({ length: 100 }, (_, i): [number, number, boolean] => [i * 10, 3, false]);
const words = (over: Partial<Made>) => lookWords(madeSit({ duration: 1200, bpm: () => 60, breaths, ...over }), TODAY);

describe('a sit in words', () => {
  it('says its length and practice, its day and moon, and what happened', () => {
    // #when
    const { title, story } = words({ settling: 400, movements: [500] });
    // #then
    expect(title).toBe('Twenty minutes of zazen.');
    expect(story).toBe('December 16, and the moon was at first quarter. Your heart settled after six minutes, and you moved once.');
  });

  it('says only what happened', () => {
    // #then
    expect(words({}).story).toBe('December 16, and the moon was at first quarter.');
    expect(words({ settling: 30 }).story).toContain('Your heart settled in the first minute.');
    expect(words({ settling: 90 }).story).toContain('Your heart settled after one minute.');
    expect(words({ movements: [10, 20] }).story).toContain('You moved twice.');
    expect(words({ movements: [10, 20, 30] }).story).toContain('You moved three times.');
  });

  it('gives a year that isn’t this one, and the moon of the sit’s own day', () => {
    // #given
    const story = (startedAt: string) => words({ startedAt }).story;
    // #then
    expect(story('2025-12-04T06:35:00+09:00')).toBe('December 4, 2025, and the moon was full.');
    expect(story('2026-12-09T06:35:00+09:00')).toBe('December 9, and the moon was new.');
    expect(story('2026-12-13T06:35:00+09:00')).toBe('December 13, and the moon was a waxing crescent.');
  });

  it('names a practice as it was typed, and a sit under a minute', () => {
    // #then
    expect(words({ practice: '<b>tea</b>' }).title).toBe('Twenty minutes of <b>tea</b>.');
    expect(words({ duration: 20 }).title).toBe('Less than a minute of zazen.');
  });

  it('says an example is one', () => {
    // #given
    const example = madeSit({ duration: 1200, bpm: () => 60, breaths, settling: 400, movements: [500] });
    // #when
    const { title, story } = exampleWords(example);
    // #then
    expect(title).toBe('Twenty minutes of zazen.');
    expect(story).toBe('An example, from pulse’s simulated strap. Your heart settled after six minutes, and you moved once.');
  });

  it('explains the picture by what is in it', () => {
    // #given
    const reading = (over: Partial<Made>) => words(over).reading;
    // #then
    expect(reading({ settling: 400 })).toBe(
      'Your heart above, in a band as wide as each breath swayed it. Your breath is beneath, and the red mark is where you settled.',
    );
    expect(reading({})).toBe('Your heart above, in a band as wide as each breath swayed it. Your breath is beneath.');
    expect(reading({ breaths: [], settling: 400 })).toBe('Your heart, in a band as wide as it swayed. The red mark is where you settled.');
    expect(reading({ bpm: undefined })).toBe('Your breath, a dash for each in-breath.');
    expect(reading({ bpm: undefined, breaths: [] })).toBe('');
  });
});

describe('a moment in words', () => {
  const point = { mean: 61.6, low: 58, high: 66 };

  it('says how far in, and the heart then', () => {
    // #then
    expect(momentWords(20, point)).toBe('In the first minute, about 62 beats a minute');
    expect(momentWords(75, point)).toBe('One minute in, about 62 beats a minute');
    expect(momentWords(505, point)).toBe('Eight minutes in, about 62 beats a minute');
  });

  it('says only how far in where no heart was heard', () => {
    // #given
    const [silent] = heartCurve(madeSit({ duration: 600 }).reading);
    // #then
    expect(momentWords(505, silent!)).toBe('Eight minutes in');
  });
});
