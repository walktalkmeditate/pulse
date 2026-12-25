export type Route = { page: 'wall' } | { page: 'begin' } | { page: 'minute' } | { page: 'sit'; file: string } | { page: 'practice'; name: string };

export const BEGIN_HREF = '#/begin';
export const MINUTE_HREF = '#/minute';
const SIT = '#/sit/';
const PRACTICE = '#/practice/';

export function parseRoute(hash: string): Route {
  if (hash === BEGIN_HREF) return { page: 'begin' };
  if (hash === MINUTE_HREF) return { page: 'minute' };
  const sit = named(hash, SIT);
  if (sit) return { page: 'sit', file: sit };
  const practice = named(hash, PRACTICE);
  if (practice) return { page: 'practice', name: practice };
  return { page: 'wall' };
}

export function sitHref(file: string): string {
  return SIT + encodeURIComponent(file);
}

export function practiceHref(name: string): string {
  return PRACTICE + encodeURIComponent(name);
}

function named(hash: string, prefix: string): string | null {
  if (!hash.startsWith(prefix)) return null;
  try {
    return decodeURIComponent(hash.slice(prefix.length)) || null;
  } catch {
    return null;
  }
}
