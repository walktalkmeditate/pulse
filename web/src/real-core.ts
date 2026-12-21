import { readFileSync } from 'node:fs';
import { initSync } from './wasm/pulse_wasm.js';

let loaded = false;

/**
 * Loads the built WASM for tests that run the real core; `npm run build:wasm`
 * makes it. Under jsdom a module's URL is served from the web folder, where
 * the tests run, rather than being a file URL.
 */
export function loadRealCore(): void {
  if (loaded) return;
  const url = new URL('./wasm/pulse_wasm_bg.wasm', import.meta.url);
  const path = decodeURIComponent(url.pathname);
  initSync({ module: readFileSync(url.protocol === 'file:' ? path : `.${path}`) });
  loaded = true;
}
