import type { BellMode } from './bell';
import type { SceneName } from './types';

const KEY = 'pulse-sit';
const MAX_MINUTES = 600;

/** The practices `pulse sit --practice` names; your own words join them. */
export const PRACTICES = ['breath', 'zazen', 'metta', 'body-scan', 'open-awareness'];
export const LENGTHS: (number | null)[] = [null, 10, 20, 30, 45, 60];
export const SCENES: SceneName[] = ['corona', 'darkroom'];
export const BELLS: BellMode[] = ['bowl', 'none'];

/** What kind of sit comes next, remembered from the last real one. */
export interface SitChoices {
  practice: string;
  minutes: number | null;
  scene: SceneName;
  bell: BellMode;
  /** Practices of your own, typed once and offered from then on. */
  practices: string[];
}

/** The CLI's own defaults: breath, open-ended, Corona, the bowl. */
export const DEFAULT_CHOICES: SitChoices = { practice: 'breath', minutes: null, scene: 'corona', bell: 'bowl', practices: [] };

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

/** The choices of the last sit, or the defaults and `first` when there was none. */
export function readChoices(storage: Storage): { choices: SitChoices; first: boolean } {
  try {
    const kept: unknown = JSON.parse(storage.getItem(KEY) ?? 'null');
    if (isChoices(kept)) return { choices: kept, first: false };
  } catch {
    // What was kept can't be read; start again from the defaults.
  }
  return { choices: DEFAULT_CHOICES, first: true };
}

export function saveChoices(storage: Storage, choices: SitChoices): void {
  try {
    storage.setItem(KEY, JSON.stringify(choices));
  } catch {
    // A browser that won't keep them asks again next time.
  }
}

/** "20 min", or "open-ended", as the CLI writes a sit's length. */
export function lengthText(minutes: number | null): string {
  return minutes === null ? 'open-ended' : `${minutes} min`;
}

/** Whole minutes from 1 to 600, as `pulse sit --minutes` takes them; nothing otherwise. */
export function minutesOf(typed: string): number | null {
  const minutes = Number(typed);
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= MAX_MINUTES ? minutes : null;
}

function isChoices(value: unknown): value is SitChoices {
  if (typeof value !== 'object' || value === null) return false;
  const kept = value as Record<string, unknown>;
  return (
    typeof kept.practice === 'string' &&
    kept.practice.trim() !== '' &&
    (kept.minutes === null || (typeof kept.minutes === 'number' && minutesOf(String(kept.minutes)) !== null)) &&
    SCENES.includes(kept.scene as SceneName) &&
    BELLS.includes(kept.bell as BellMode) &&
    Array.isArray(kept.practices) &&
    kept.practices.every((practice) => typeof practice === 'string')
  );
}
