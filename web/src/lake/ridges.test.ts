// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { LOOKS } from './looks';
import { farShoreSvg } from './ridges';

describe('the far shore', () => {
  it('is the same shore every time', () => {
    // #then
    expect(farShoreSvg(2000, 670, LOOKS.dark)).toBe(farShoreSvg(2000, 670, LOOKS.dark));
    expect(farShoreSvg(2000, 670, LOOKS.dark)).not.toBe(farShoreSvg(2000, 670, LOOKS.light));
  });

  it('stands alone as a picture: well-formed, with every color and filter it uses inside it', () => {
    // #given
    const svg = farShoreSvg(900, 400, LOOKS.light);
    // #when
    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const ids = new Set([...parsed.querySelectorAll('[id]')].map((node) => node.id));
    const used = [...svg.matchAll(/url\(#([^)]+)\)/g)].map((match) => match[1]!);
    // #then
    expect(parsed.querySelector('parsererror')).toBeNull();
    expect(svg).not.toContain('var(');
    expect(svg).not.toContain('NaN');
    expect(used.filter((id) => !ids.has(id))).toEqual([]);
  });
});
