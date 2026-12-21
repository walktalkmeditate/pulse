import { describe, expect, it } from 'vitest';
import { DEFAULT_CHOICES, readChoices, saveChoices } from './choices';

function storage(initial: Record<string, string> = {}) {
  const kept = new Map(Object.entries(initial));
  return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
}

describe('a sit’s choices', () => {
  it('start as the CLI’s defaults, the first time', () => {
    // #given
    const fresh = storage();
    // #when
    const read = readChoices(fresh);
    // #then
    expect(read).toEqual({ choices: DEFAULT_CHOICES, first: true });
    expect(DEFAULT_CHOICES).toEqual({ practice: 'breath', minutes: null, scene: 'corona', bell: 'bowl', practices: [] });
  });

  it('are remembered from the last sit', () => {
    // #given
    const kept = storage();
    const last = { practice: 'walking', minutes: 25, scene: 'darkroom' as const, bell: 'none' as const, practices: ['walking'] };
    // #when
    saveChoices(kept, last);
    // #then
    expect(readChoices(kept)).toEqual({ choices: last, first: false });
  });

  it('fall back to the defaults when what was kept can’t be read', () => {
    // #given
    const kept = storage({ 'pulse-sit': '{"practice": 3, "minutes": "soon"' });
    // #when
    const read = readChoices(kept);
    // #then
    expect(read).toEqual({ choices: DEFAULT_CHOICES, first: true });
  });
});
