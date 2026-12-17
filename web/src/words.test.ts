import { describe, expect, it } from 'vitest';
import { wrapLines } from './words';

const width = (text: string) => Array.from(text).length;

describe('the note under the cover picture', () => {
  it('wraps at spaces', () => {
    expect(wrapLines('one two three four', 10, width)).toEqual(['one two', 'three four']);
  });

  it('wraps a note written without spaces', () => {
    const lines = wrapLines('今日は雨の音を聞きながら静かに座った', 10, width);
    expect(lines).toEqual(['今日は雨の音を聞きな', 'がら静かに座った']);
  });

  it('breaks a word too long for any line', () => {
    expect(wrapLines('see https://example.com/a-very-long-path ok', 10, width, 8)).toEqual([
      'see',
      'https://ex',
      'ample.com/',
      'a-very-lon',
      'g-path ok',
    ]);
  });

  it('ends a note too long for four lines with an ellipsis that fits', () => {
    const lines = wrapLines('aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj', 9, width);
    expect(lines).toHaveLength(4);
    expect(lines[3]?.endsWith('…')).toBe(true);
    expect(lines.every((line) => width(line) <= 9)).toBe(true);
  });
});
