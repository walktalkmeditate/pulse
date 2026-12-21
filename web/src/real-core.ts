import { readFileSync } from 'node:fs';
import { initSync } from './wasm/pulse_wasm.js';

let loaded = false;

/** Loads the built WASM for tests that run the real core; `npm run build:wasm` makes it. */
export function loadRealCore(): void {
  if (loaded) return;
  initSync({ module: readFileSync(new URL('./wasm/pulse_wasm_bg.wasm', import.meta.url)) });
  loaded = true;
}
