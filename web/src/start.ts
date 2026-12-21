import { el, prose } from './dom';
import { FolderStore, type SessionStore } from './store';

const SITS_API = '/api/sits';
const UNAUTHORIZED = 401;

/**
 * `pulse open`'s folder wherever pulse open serves the page, with its key or
 * without (then the page says the key no longer works); this browser's own
 * storage anywhere else, whatever the address carries.
 */
export async function chooseStore(
  token: string | null,
  servedByPulseOpen: () => Promise<boolean>,
  browser: () => Promise<SessionStore>,
): Promise<SessionStore> {
  return (await servedByPulseOpen()) ? new FolderStore(token) : browser();
}

/** Whether pulse open serves this page: only its API answers a call without the key by asking for one. */
export async function servedByPulseOpen(fetcher: typeof fetch = fetch.bind(globalThis)): Promise<boolean> {
  try {
    return (await fetcher(SITS_API)).status === UNAUTHORIZED;
  } catch {
    return false;
  }
}

/**
 * Replaces the page with why the dashboard couldn't start. Under `pulse open`
 * the key has left the address bar by then, so another browser needs the
 * address pulse printed.
 */
export function cantStart(app: HTMLElement, err: unknown, kind: SessionStore['kind'] = 'folder'): void {
  const elsewhere =
    kind === 'folder' ? 'open the address `pulse open` printed in another browser' : 'try another browser';
  notice(app, `pulse couldn't start in this browser (${reasonOf(err)}). Reload the page, or ${elsewhere}.`);
}

/** Replaces the page with why this browser won't keep sits. */
export function cantKeep(app: HTMLElement, err: unknown): void {
  notice(
    app,
    `pulse can’t keep sits in this browser (${reasonOf(err)}). It may be blocking sites from storing data: allow it for this site, or try another browser.`,
  );
}

/** Replaces the page with the tab to close before an update can go on. */
export function cantUpgrade(app: HTMLElement): void {
  notice(app, 'pulse was updated, but another tab still has the old version open. Close it, then reload this page.');
}

function notice(app: HTMLElement, message: string): void {
  app.replaceChildren(el('p', { class: 'notice' }, ...prose(message)));
}

function reasonOf(err: unknown): string {
  return err instanceof Error || err instanceof DOMException ? err.message : String(err);
}
