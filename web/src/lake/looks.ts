import type { Theme } from '../theme';

export type Tone = [number, number, number];

/** The lake's colors, from pilgrim-podcast's night and day palettes. */
export interface LakeLook {
  theme: Theme;
  paper: Tone;
  ink: Tone;
  /** The ridges' ink, and how strongly it is laid on. */
  ridge: Tone;
  ridgeStrength: number;
  moon: Tone;
  lantern: Tone;
  stone: { top: Tone; side: Tone };
  cushion: Tone;
  /** The face under the hat's brim. */
  shade: Tone;
}

export const LOOKS: Record<Theme, LakeLook> = {
  dark: {
    theme: 'dark',
    paper: [18, 22, 29],
    ink: [238, 233, 223],
    ridge: [206, 214, 226],
    ridgeStrength: 0.6,
    moon: [251, 243, 223],
    lantern: [244, 172, 86],
    stone: { top: [35, 40, 49], side: [22, 26, 33] },
    cushion: [66, 72, 86],
    shade: [18, 22, 29],
  },
  light: {
    theme: 'light',
    paper: [243, 241, 235],
    ink: [44, 36, 30],
    ridge: [44, 36, 30],
    ridgeStrength: 1,
    moon: [255, 252, 244],
    lantern: [222, 146, 58],
    stone: { top: [212, 206, 196], side: [172, 166, 156] },
    cushion: [120, 108, 98],
    shade: [104, 93, 82],
  },
};

export function rgba([r, g, b]: Tone, alpha: number): string {
  return `rgba(${r},${g},${b},${Number(Math.max(alpha, 0).toFixed(3))})`;
}

export function toneOf(hex: string): Tone {
  return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as Tone;
}

export function mixTones(a: Tone, b: Tone, k: number): Tone {
  return a.map((v, i) => Math.round(v + (b[i]! - v) * k)) as Tone;
}
