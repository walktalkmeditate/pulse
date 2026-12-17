import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import './style.css';

import { el } from './dom';
import { parseRoute } from './routes';
import { guessHemisphere, type Hemisphere, HEMISPHERE_KEY } from './season';
import { sitPage } from './sit';
import { FolderStore, type SessionStore, StoreError } from './store';
import { chosenTheme, otherTheme, type Theme, THEME_KEY } from './theme';
import { captureToken } from './token';
import { wallPage } from './wall';
import { loadCore, open, sealPicture } from './wasm';

interface Page {
  store: SessionStore;
  theme: Theme;
  hemisphere: Hemisphere;
}

async function boot(): Promise<void> {
  const { token, route } = captureToken(location.hash, localStorage);
  if (location.hash !== route) history.replaceState(null, '', route);
  const prefersDark = matchMedia('(prefers-color-scheme: dark)').matches;
  const saved = localStorage.getItem(HEMISPHERE_KEY);
  const page: Page = {
    store: new FolderStore(token),
    theme: chosenTheme(localStorage.getItem(THEME_KEY), prefersDark),
    hemisphere:
      saved === 'north' || saved === 'south'
        ? saved
        : guessHemisphere(Intl.DateTimeFormat().resolvedOptions().timeZone),
  };
  await loadCore();
  addEventListener('hashchange', () => void render(page));
  await render(page);
}

async function render(page: Page): Promise<void> {
  document.documentElement.dataset.theme = page.theme;
  const app = document.getElementById('app')!;
  const main = el('main', {});
  app.replaceChildren(header(page), main, footer(page));
  const route = parseRoute(location.hash);
  try {
    if (route.page === 'wall') {
      const listing = await page.store.list();
      main.append(
        wallPage(listing, {
          theme: page.theme,
          hemisphere: page.hemisphere,
          draw: (sit, theme) => sealPicture(sit.seal, theme),
        }),
      );
    } else {
      const opened = open(await page.store.get(route.file));
      main.append(
        el('a', { class: 'back', href: '#/' }, '← all sits'),
        sitPage(opened, { theme: page.theme, draw: (o, theme) => sealPicture(o.seal, theme) }),
      );
    }
  } catch (err) {
    const message = err instanceof StoreError || err instanceof Error ? err.message : String(err);
    main.append(el('p', { class: 'notice' }, message), el('a', { class: 'back', href: '#/' }, '← all sits'));
  }
}

function header(page: Page): HTMLElement {
  const toggle = el('button', { class: 'theme', type: 'button', 'aria-label': 'Switch light and dark' }, '◐');
  toggle.addEventListener('click', () => {
    page.theme = otherTheme(page.theme);
    localStorage.setItem(THEME_KEY, page.theme);
    void render(page);
  });
  return el('header', {}, el('a', { class: 'word', href: '#/' }, 'pulse'), toggle);
}

function footer(page: Page): HTMLElement {
  const other: Hemisphere = page.hemisphere === 'north' ? 'south' : 'north';
  const flip = el('button', { class: 'link', type: 'button' }, `use the ${other}ern seasons`);
  flip.addEventListener('click', () => {
    page.hemisphere = other;
    localStorage.setItem(HEMISPHERE_KEY, other);
    void render(page);
  });
  return el('footer', {}, `Seasons follow the ${page.hemisphere}ern hemisphere · `, flip);
}

void boot();
