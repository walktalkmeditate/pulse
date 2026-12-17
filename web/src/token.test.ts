import { describe, expect, it } from 'vitest';
import { captureToken } from './token';

function memory(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

describe('captureToken', () => {
  it('keeps the launch token for the tab and sends the page to the wall', () => {
    const storage = memory();
    expect(captureToken('#token=abc123', storage)).toEqual({ token: 'abc123', route: '#/' });
    expect(storage.getItem('pulse-token')).toBe('abc123');
  });

  it('finds the token again after the address bar was cleaned', () => {
    const storage = memory({ 'pulse-token': 'abc123' });
    expect(captureToken('#/sit/a.pulse.json', storage)).toEqual({
      token: 'abc123',
      route: '#/sit/a.pulse.json',
    });
  });

  it('has no token when the page was opened without one', () => {
    expect(captureToken('', memory())).toEqual({ token: null, route: '#/' });
  });
});
