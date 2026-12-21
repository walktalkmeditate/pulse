import { describe, expect, it } from 'vitest';
import { captureToken } from './token';

function memory(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

/** Storage as a browser that blocks site data gives it: even reaching for it throws. */
function blocked(): never {
  throw new DOMException('Access is denied for this document.', 'SecurityError');
}

describe('captureToken', () => {
  it('keeps the launch token for the tab and sends the page to the wall', () => {
    const storage = memory();
    expect(captureToken('#token=abc123', () => storage)).toEqual({ token: 'abc123', route: '#/' });
    expect(storage.getItem('pulse-token')).toBe('abc123');
  });

  it('finds the token again after the address bar was cleaned', () => {
    const storage = memory({ 'pulse-token': 'abc123' });
    expect(captureToken('#/sit/a.pulse.json', () => storage)).toEqual({
      token: 'abc123',
      route: '#/sit/a.pulse.json',
    });
  });

  it('has no token when the page was opened without one', () => {
    expect(captureToken('', () => memory())).toEqual({ token: null, route: '#/' });
  });

  it('still takes the token from the address when the browser blocks storage', () => {
    // #given
    const hash = '#token=abc123';
    // #when
    const captured = captureToken(hash, blocked);
    // #then
    expect(captured).toEqual({ token: 'abc123', route: '#/' });
  });

  it('has no token, and doesn’t fail, when the browser blocks storage and the address has none', () => {
    // #given
    const hash = '#/sit/a.pulse.json';
    // #when
    const captured = captureToken(hash, blocked);
    // #then
    expect(captured).toEqual({ token: null, route: '#/sit/a.pulse.json' });
  });
});
