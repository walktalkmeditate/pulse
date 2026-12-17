export type Route = { page: 'wall' } | { page: 'sit'; file: string };

const SIT = '#/sit/';

export function parseRoute(hash: string): Route {
  if (!hash.startsWith(SIT)) return { page: 'wall' };
  try {
    const file = decodeURIComponent(hash.slice(SIT.length));
    return file ? { page: 'sit', file } : { page: 'wall' };
  } catch {
    return { page: 'wall' };
  }
}

export function sitHref(file: string): string {
  return SIT + encodeURIComponent(file);
}
