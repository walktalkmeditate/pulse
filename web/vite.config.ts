import { defineConfig } from 'vite';

// Served at the root of 127.0.0.1:<port> by `pulse open`, and later at the
// root of pulse.pilgrimapp.org. Pages live in the hash, so no path ever has to
// exist on the server. Nothing is inlined as a data: URL, which the server's
// font-src 'self' would block.
export default defineConfig({
  base: '/',
  build: {
    target: 'esnext',
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
});
