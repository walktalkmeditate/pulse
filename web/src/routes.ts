export type Route = { page: 'wall' } | { page: 'begin' } | { page: 'minute' } | { page: 'sit'; file: string } | { page: 'example'; n: number } | { page: 'practice'; name: string };

export const BEGIN_HREF = '#/begin';
export const MINUTE_HREF = '#/minute';
/** How many example sits float on a first visit's lake. */
export const EXAMPLES = 12;
const EXAMPLE = '#/example/';
const SIT = '#/sit/';
const PRACTICE = '#/practice/';

export function parseRoute(hash: string): Route {
  if (hash === BEGIN_HREF) return { page: 'begin' };
  if (hash === MINUTE_HREF) return { page: 'minute' };
  const example = Number(/^[1-9]\d*$/.exec(named(hash, EXAMPLE) ?? '')?.[0]);
  if (example <= EXAMPLES) return { page: 'example', n: example };
  const sit = named(hash, SIT);
  if (sit) return { page: 'sit', file: sit };
  const practice = named(hash, PRACTICE);
  if (practice) return { page: 'practice', name: practice };
  return { page: 'wall' };
}

export function sitHref(file: string): string {
  return SIT + encodeURIComponent(file);
}

export function exampleHref(n: number): string {
  return EXAMPLE + n;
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
