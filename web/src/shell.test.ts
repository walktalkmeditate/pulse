// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { holdControl, pageFooter, pageHeader, readPageBell, savePageBell } from './shell';

const button = (page: HTMLElement, name: string) =>
  [...page.querySelectorAll('button')].find((node) => (node.getAttribute('aria-label') ?? node.textContent) === name)!;

describe('the header', () => {
  it('leads home from the pulse mark', () => {
    // #given
    const header = pageHeader({ theme: 'dark', changeTheme: () => {}, bell: null });
    // #when
    const home = header.querySelector('a')!;
    // #then
    expect([home.getAttribute('href'), home.textContent, home.querySelector('svg')?.getAttribute('aria-hidden')]).toEqual(['#/', 'pulse', 'true']);
  });

  it('says which way its theme button goes', () => {
    // #given
    let changed = 0;
    const night = pageHeader({ theme: 'dark', changeTheme: () => (changed += 1), bell: null });
    const day = pageHeader({ theme: 'light', changeTheme: () => {}, bell: null });
    // #when
    button(night, 'Change to day').click();
    // #then
    expect([changed, button(day, 'Change to night') !== undefined]).toEqual([1, true]);
  });

  it('turns the bell on and off where a page has one, and has no bell elsewhere', () => {
    // #given
    const turned: boolean[] = [];
    const header = pageHeader({ theme: 'dark', changeTheme: () => {}, bell: { on: false, turn: (on) => turned.push(on) } });
    // #when
    button(header, 'Turn the bell on').click();
    button(header, 'Turn the bell off').click();
    // #then
    expect(turned).toEqual([true, false]);
    expect(pageHeader({ theme: 'dark', changeTheme: () => {}, bell: null }).querySelectorAll('button')).toHaveLength(1);
  });
});

describe('the footer', () => {
  it('names the hemisphere and offers the other, says pulse isn’t medical, and links its source and its siblings', () => {
    // #given
    let changed = 0;
    const footer = pageFooter({ hemisphere: 'north', changeHemisphere: () => (changed += 1) });
    // #when
    button(footer, 'use the southern seasons').click();
    const links = [...footer.querySelectorAll('a')].map((link) => link.getAttribute('href'));
    // #then
    expect(changed).toBe(1);
    expect(footer.textContent).toContain('Seasons follow the northern hemisphere');
    expect(footer.textContent).toContain('pulse is not a medical device');
    expect(links).toEqual(['https://pilgrimapp.org/', 'https://podcast.pilgrimapp.org/', 'https://github.com/walktalkmeditate/pulse']);
  });
});

describe('the page’s bell', () => {
  it('is off until it is turned on, and remembered', () => {
    // #given
    const kept = new Map<string, string>();
    const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
    // #when
    const before = readPageBell(() => storage);
    savePageBell(() => storage, true);
    // #then
    expect([before, readPageBell(() => storage)]).toEqual([false, true]);
  });

  it('is off, and says nothing, in a browser that keeps nothing', () => {
    // #given
    const refuse = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    // #then
    expect(readPageBell(refuse)).toBe(false);
    expect(() => savePageBell(refuse, true)).not.toThrow();
  });
});

describe('a control that builds the page again', () => {
  const page = () => {
    const app = document.createElement('div');
    const link = () => {
      const node = document.createElement('button');
      node.className = 'link';
      node.textContent = 'export all sits';
      return node;
    };
    app.append(
      pageHeader({ theme: 'dark', changeTheme: () => {}, bell: null }),
      link(),
      pageFooter({ hemisphere: 'north', changeHemisphere: () => {} }),
    );
    document.body.replaceChildren(app);
    return app;
  };

  it('has the focus again afterwards, and not a button like it elsewhere on the page', () => {
    for (const [region, control] of [
      ['footer', 'button.link'],
      ['.top', 'button.theme'],
    ] as const) {
      // #given
      const app = page();
      app.querySelector<HTMLElement>(`${region} ${control}`)!.focus();
      // #when
      const giveBack = holdControl(app);
      app.replaceChildren(...page().childNodes);
      document.body.replaceChildren(app);
      giveBack();
      // #then
      expect(document.activeElement).toBe(app.querySelector(`${region} ${control}`));
    }
  });

  it('leaves the focus alone when it was elsewhere', () => {
    // #given
    const app = page();
    app.querySelector<HTMLElement>(':scope > button')!.focus();
    // #when
    holdControl(app)();
    // #then
    expect(document.activeElement).toBe(app.querySelector(':scope > button'));
  });
});
