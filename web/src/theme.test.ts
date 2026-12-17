import { describe, expect, it } from 'vitest';
import { chosenTheme, otherTheme } from './theme';

describe('theme', () => {
  it('follows the system until a choice is saved', () => {
    expect(chosenTheme(null, true)).toBe('dark');
    expect(chosenTheme(null, false)).toBe('light');
    expect(chosenTheme('light', true)).toBe('light');
    expect(chosenTheme('dark', false)).toBe('dark');
    expect(chosenTheme('sepia', true)).toBe('dark');
  });

  it('toggles between light and dark', () => {
    expect(otherTheme('light')).toBe('dark');
    expect(otherTheme('dark')).toBe('light');
  });
});
