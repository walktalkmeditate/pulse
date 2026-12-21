// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { cantKeep, cantStart, chooseStore } from './start';
import type { SessionStore } from './store';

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

  it('says the website couldn’t start without sending anyone to pulse open', () => {
    // #given
    const app = document.createElement('div');
    // #when
    cantStart(app, new TypeError('Failed to fetch'), 'browser');
    // #then
    expect(app.textContent).toBe("pulse couldn't start in this browser (Failed to fetch). Reload the page, or try another browser.");
  });
});

describe('a browser that won’t keep sits', () => {
  it('says so, with the browser’s reason, and what to try', () => {
    // #given
    const app = document.createElement('div');
    // #when
    cantKeep(app, new DOMException('The operation is insecure.', 'SecurityError'));
    // #then
    expect(app.textContent).toBe(
      'pulse can’t keep sits in this browser (The operation is insecure.). It may be blocking sites from storing data: allow it for this site, or try another browser.',
    );
  });
});

describe('the store the page uses', () => {
  it('is pulse open’s folder when the page has its key, and this browser’s storage otherwise', async () => {
    // #given
    const kept = { kind: 'browser' } as SessionStore;
    let opened = 0;
    const browser = async () => {
      opened += 1;
      return kept;
    };
    // #when
    const stores = [await chooseStore('key', browser), await chooseStore(null, browser)];
    // #then
    expect(stores.map((store) => store.kind)).toEqual(['folder', 'browser']);
    expect([stores[1] === kept, opened]).toEqual([true, 1]);
  });
});
