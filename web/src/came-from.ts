const FAMILY = 'pilgrimapp.org';

/** Whether a visit to `origin` followed a link from another of Pilgrim's sites, as far as the browser says. */
export function cameFromSibling(referrer: string, origin: string): boolean {
  if (!URL.canParse(referrer)) return false;
  const from = new URL(referrer);
  const related = from.hostname === FAMILY || from.hostname.endsWith(`.${FAMILY}`);
  return from.protocol === 'https:' && related && from.origin !== origin;
}
