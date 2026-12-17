import { el, prose } from './dom';

/**
 * Replaces the page with why the dashboard couldn't start. The key has left
 * the address bar by then, so another browser needs the address pulse printed.
 */
export function cantStart(app: HTMLElement, err: unknown): void {
  const reason = err instanceof Error ? err.message : String(err);
  app.replaceChildren(
    el(
      'p',
      { class: 'notice' },
      ...prose(
        `pulse couldn't start in this browser (${reason}). Reload the page, or open the address \`pulse open\` printed in another browser.`,
      ),
    ),
  );
}
