import type { Theme } from './theme';

export type Hemisphere = 'north' | 'south';
type Season = 'winter' | 'spring' | 'summer' | 'autumn';

export const HEMISPHERE_KEY = 'pulse-hemisphere';

export const TINTS: Record<Theme, Record<Season, string>> = {
  light: { winter: '#ECEEEE', spring: '#EEF1E6', summer: '#F5EFE0', autumn: '#F3E9DE' },
  dark: { winter: '#151B25', spring: '#141D19', summer: '#1E1C15', autumn: '#201914' },
};

// Day of the year (0-based) at each season's center in the northern hemisphere:
// 15 January, 15 April, 15 July, 15 October.
const CENTERS: [number, Season][] = [
  [14, 'winter'],
  [104, 'spring'],
  [195, 'summer'],
  [287, 'autumn'],
];
const YEAR = 365;

const SOUTHERN_PREFIXES = ['Australia/', 'Antarctica/', 'America/Argentina/'];
const SOUTHERN_ZONES = new Set([
  'America/Santiago',
  'America/Sao_Paulo',
  'America/Montevideo',
  'America/Asuncion',
  'America/La_Paz',
  'America/Lima',
  'Africa/Johannesburg',
  'Africa/Maputo',
  'Africa/Windhoek',
  'Africa/Harare',
  'Africa/Lusaka',
  'Indian/Mauritius',
  'Indian/Reunion',
  'Pacific/Auckland',
  'Pacific/Chatham',
  'Pacific/Fiji',
  'Pacific/Tongatapu',
]);

export function guessHemisphere(timeZone: string): Hemisphere {
  const southern = SOUTHERN_PREFIXES.some((prefix) => timeZone.startsWith(prefix)) || SOUTHERN_ZONES.has(timeZone);
  return southern ? 'south' : 'north';
}

/** The paper tint for a sit on `date` (YYYY-MM-DD, the sit's own local date). */
export function seasonTint(date: string, hemisphere: Hemisphere, theme: Theme): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const dayOfYear = (Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / 86_400_000;
  const shifted = hemisphere === 'north' ? dayOfYear : (dayOfYear + YEAR / 2) % YEAR;
  const next = CENTERS.findIndex(([center]) => center > shifted);
  const [toCenter, to] = CENTERS[next === -1 ? 0 : next]!;
  const [fromCenter, from] = CENTERS[next <= 0 ? CENTERS.length - 1 : next - 1]!;
  const span = (toCenter - fromCenter + YEAR) % YEAR;
  const into = (shifted - fromCenter + YEAR) % YEAR;
  return blend(TINTS[theme][from], TINTS[theme][to], into / span);
}

function blend(a: string, b: string, t: number): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  const mixed = [0, 1, 2].map((i) => Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t));
  return `#${mixed.map((v) => v.toString(16).padStart(2, '0').toUpperCase()).join('')}`;
}
