const SYNODIC_DAYS = 29.530588853;
const KNOWN_NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
const DAY_MS = 86_400_000;
const PHASES = [
  'new moon',
  'waxing crescent',
  'first quarter',
  'waxing gibbous',
  'full moon',
  'waning gibbous',
  'last quarter',
  'waning crescent',
];

/** How far the moon is through its month: 0 when new, 0.5 when full. */
export function moonPhase(date: Date): number {
  const days = (date.getTime() - KNOWN_NEW_MOON) / DAY_MS;
  return (((days % SYNODIC_DAYS) + SYNODIC_DAYS) % SYNODIC_DAYS) / SYNODIC_DAYS;
}

export function phaseName(phase: number): string {
  return PHASES[Math.round(phase * 8) % 8]!;
}

/** "a full moon", "the first quarter". */
export function moonSaid(date: Date): string {
  const name = phaseName(moonPhase(date));
  return `${name.endsWith('quarter') ? 'the' : 'a'} ${name}`;
}

/** The moon of a day gone by, after "the moon was": "full", "at first quarter", "a waning crescent". */
export function moonWas(date: Date): string {
  const name = phaseName(moonPhase(date));
  if (name.endsWith(' moon')) return name.replace(' moon', '');
  return `${name.endsWith('quarter') ? 'at' : 'a'} ${name}`;
}

/** The lit part of a moon of radius `r`, as SVG path data. */
export function moonPath(phase: number, cx: number, cy: number, r: number): string {
  const [top, bottom] = [`${cx} ${cy - r}`, `${cx} ${cy + r}`];
  const across = (Math.abs(Math.cos(2 * Math.PI * phase)) * r).toFixed(2);
  const waxing = phase < 0.5;
  const outer = waxing ? 1 : 0;
  const inner = waxing ? (phase < 0.25 ? 0 : 1) : phase > 0.75 ? 1 : 0;
  return `M${top}A${r} ${r} 0 0 ${outer} ${bottom}A${across} ${r} 0 0 ${inner} ${top}Z`;
}
