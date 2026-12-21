// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { cantKeep, cantStart, cantUpgrade, chooseStore, servedByPulseOpen } from './start';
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

describe('an update another tab holds back', () => {
  it('says which tab to close', () => {
    // #given
    const app = document.createElement('div');
    // #when
    cantUpgrade(app);
    // #then
    expect(app.textContent).toBe(
      'pulse was updated, but another tab still has the old version open. Close it, then reload this page.',
    );
  });
});

describe('the store the page uses', () => {
  const kept = { kind: 'browser' } as SessionStore;

  it('is pulse open’s folder wherever pulse open serves the page, with its key or without', async () => {
    // #given
    const servedHere = async () => true;
    const browser = async () => kept;
    // #when
    const stores = [await chooseStore('key', servedHere, browser), await chooseStore(null, servedHere, browser)];
    // #then
    expect(stores.map((store) => store.kind)).toEqual(['folder', 'folder']);
  });

  it('is this browser’s storage anywhere else, even when the address carries a key', async () => {
    // #given
    const elsewhere = async () => false;
    let opened = 0;
    const browser = async () => {
      opened += 1;
      return kept;
    };
    // #when
    const stores = [await chooseStore(null, elsewhere, browser), await chooseStore('stray', elsewhere, browser)];
    // #then
    expect([stores[0] === kept, stores[1] === kept, opened]).toEqual([true, true, 2]);
  });
});

describe('telling whether pulse open serves the page', () => {
  it('is pulse open when its API asks for the key', async () => {
    // #given
    const answers = [401, 404, 200];
    // #when
    const served = await Promise.all(
      answers.map((status) => servedByPulseOpen((async () => new Response('', { status })) as typeof fetch)),
    );
    // #then
    expect(served).toEqual([true, false, false]);
  });

  it('isn’t pulse open when nothing answers', async () => {
    // #given
    const offline = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    // #when
    const served = await servedByPulseOpen(offline);
    // #then
    expect(served).toBe(false);
  });
});
