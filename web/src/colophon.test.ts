// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { colophon } from './colophon';

describe('the colophon', () => {
  it('says pulse is not a medical device and links to its source', () => {
    // #given
    const line = colophon();
    // #when
    const link = line.querySelector('a');
    // #then
    expect(line.textContent).toBe('pulse is not a medical device · source');
    expect(link?.getAttribute('href')).toBe('https://github.com/walktalkmeditate/pilgrim-pulse');
  });
});
