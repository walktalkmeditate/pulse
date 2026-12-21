import { el, prose } from './dom';
import { FolderStore, type SessionStore } from './store';

/** `pulse open`'s folder when the page has its key; otherwise this browser's own storage. */
export async function chooseStore(token: string | null, browser: () => Promise<SessionStore>): Promise<SessionStore> {
  return token ? new FolderStore(token) : browser();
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

function notice(app: HTMLElement, message: string): void {
  app.replaceChildren(el('p', { class: 'notice' }, ...prose(message)));
}

function reasonOf(err: unknown): string {
  return err instanceof Error || err instanceof DOMException ? err.message : String(err);
}
