import { describe, expect, it } from 'vitest';
import { cameFromSibling } from './came-from';

const HERE = 'https://pulse.pilgrimapp.org';

describe('where a visit came from', () => {
  it('knows the sibling sites', () => {
    for (const referrer of ['https://pilgrimapp.org/', 'https://podcast.pilgrimapp.org/episodes/3', 'https://www.pilgrimapp.org/now']) {
      expect(cameFromSibling(referrer, HERE)).toBe(true);
    }
  });

  it('takes nobody else for one', () => {
    for (const referrer of [
      '',
      'not a url',
      'http://pilgrimapp.org/',
      'https://pilgrimapp.org.evil.com/',
      'https://notpilgrimapp.org/',
      'https://example.com/?from=https://pilgrimapp.org/',
      'https://pulse.pilgrimapp.org/',
    ]) {
      expect(cameFromSibling(referrer, HERE)).toBe(false);
    }
  });
});
