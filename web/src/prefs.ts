const YEAR_SECONDS = 365 * 24 * 60 * 60;

/**
 * Light or dark and the hemisphere are kept in cookies: `pulse open` listens
 * on a new port each launch, and every port is its own origin with its own
 * localStorage, but cookies belong to the host and outlive the port.
 */
export function readPref(cookie: string, name: string): string | null {
  for (const part of cookie.split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return decodeURIComponent(value.join('='));
  }
  return null;
}

export function prefCookie(name: string, value: string): string {
  return `${name}=${encodeURIComponent(value)}; Max-Age=${YEAR_SECONDS}; Path=/; SameSite=Strict`;
}
