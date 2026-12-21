import { defineConfig } from 'vite';
import { version } from './package.json';

// Served at the root of 127.0.0.1:<port> by `pulse open`, and later at the
// root of pulse.pilgrimapp.org. Pages live in the hash, so no path ever has to
// exist on the server. Nothing is inlined as a data: URL, which the server's
// font-src 'self' would block. Zips count as assets so the tests can read their
// fixtures with `?inline`; the app itself imports none. The app's version comes
// from package.json, so a release bumps it in one place.
export default defineConfig({
  base: '/',
  define: { __PULSE_VERSION__: JSON.stringify(version) },
  assetsInclude: ['**/*.zip'],
  build: {
    target: 'esnext',
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
});
