import init, {
  braidSvg,
  hankoSvg,
  inkScrollSvg,
  openSit,
  plotterSvg,
  poincareSvg,
  practiceInk,
  practicePortrait,
  practiceSeal,
  practiceWeeks,
  sealSvg,
} from './wasm/pulse_wasm.js';
import type { Stretch } from './stretch';
import type { Theme } from './theme';
import type { Band, Cloud, Measure, Opened, Picture, Seal, Weeks } from './types';

export function loadCore(): Promise<unknown> {
  return init();
}

export function open(sessionJson: string): Opened {
  return JSON.parse(openSit(sessionJson));
}

export function sealPicture(seal: Seal, theme: Theme): string {
  return sealSvg(JSON.stringify(seal), theme);
}

export function plotterPicture(seal: Seal): string {
  return plotterSvg(JSON.stringify(seal));
}

export function hankoPicture(seal: Seal): string {
  return hankoSvg(JSON.stringify(seal));
}

/** `reading` is the opened sit's reading as JSON, kept so it isn't serialized for every picture. */
export function inkScrollPicture(reading: string, practice: string, theme: Theme): Picture {
  return JSON.parse(inkScrollSvg(reading, practice, theme));
}

export function braidPicture(reading: string, practice: string, theme: Theme, stretch: Stretch): Picture {
  return JSON.parse(braidSvg(reading, practice, theme, stretch.from, stretch.to));
}

export function cloudPicture(reading: string, practice: string, theme: Theme, stretch: Stretch): Cloud {
  return JSON.parse(poincareSvg(reading, practice, theme, stretch.from, stretch.to));
}

/** RGBA pixels, `size` square, of the long exposure of `seals`. */
export function practiceSealPixels(seals: Seal[], size: number, theme: Theme): Uint8Array {
  return practiceSeal(JSON.stringify(seals), size, theme);
}

export function weeksOf(points: [string, Measure][]): Weeks {
  return JSON.parse(practiceWeeks(JSON.stringify(points)));
}

export function portraitOf(curves: (number | null)[][]): (Band | null)[] {
  return JSON.parse(practicePortrait(JSON.stringify(curves)));
}

export function inkOf(practice: string, theme: Theme): string {
  return practiceInk(practice, theme);
}
