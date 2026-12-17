// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { prefCookie, readPref } from './prefs';

describe('remembered choices', () => {
  it('read one choice out of the page’s cookies', () => {
    expect(readPref('a=1; pulse-theme=dark; b=2', 'pulse-theme')).toBe('dark');
    expect(readPref('pulse-theme-x=light', 'pulse-theme')).toBeNull();
    expect(readPref('', 'pulse-theme')).toBeNull();
  });

  it('are kept for a year on every port of the host', () => {
    expect(prefCookie('pulse-hemisphere', 'south')).toBe(
      'pulse-hemisphere=south; Max-Age=31536000; Path=/; SameSite=Strict',
    );
  });

  it('round-trip through the browser', () => {
    document.cookie = prefCookie('pulse-theme', 'light');
    document.cookie = prefCookie('pulse-hemisphere', 'south');
    expect(readPref(document.cookie, 'pulse-theme')).toBe('light');
    expect(readPref(document.cookie, 'pulse-hemisphere')).toBe('south');
  });
});
