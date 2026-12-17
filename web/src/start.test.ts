// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { cantStart } from './start';

describe('a dashboard that could not start', () => {
  it('says why and what to try instead of leaving the page blank', () => {
    // #given
    const app = document.createElement('div');
    // #when
    cantStart(app, new TypeError('Failed to fetch'));
    // #then
    expect(app.textContent).toBe(
      "pulse couldn't start in this browser (Failed to fetch). Reload the page, or open the address pulse open printed in another browser.",
    );
  });
});
