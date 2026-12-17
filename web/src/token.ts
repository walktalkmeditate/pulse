const KEY = 'pulse-token';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

/**
 * `pulse open` hands the page its key in the address as `#token=…`. The key is
 * kept in this origin's storage, so tabs opened from the page share it; each
 * launch listens on its own port, which makes it its own origin. The page then
 * moves on to the wall, so the key doesn't sit in the address bar or history.
 */
export function captureToken(hash: string, storage: Storage): { token: string | null; route: string } {
  if (hash.startsWith('#token=')) {
    const token = hash.slice('#token='.length);
    storage.setItem(KEY, token);
    return { token, route: '#/' };
  }
  return { token: storage.getItem(KEY), route: hash || '#/' };
}
