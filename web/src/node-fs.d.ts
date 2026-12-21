// The web tests read the built WASM from disk through Node, the one Node API
// they use; the app itself never imports it.
declare module 'node:fs' {
  export function readFileSync(path: URL): Uint8Array<ArrayBuffer>;
}
