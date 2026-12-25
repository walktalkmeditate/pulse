import init, {
  analysisVersion as coreAnalysisVersion,
  assembleJournal as coreAssembleJournal,
  braidSvg,
  hankoSvg,
  inkScrollSvg,
  LiveSit,
  openSit,
  plotterSvg,
  poincareSvg,
  practiceInk,
  practicePortrait,
  practiceSeal,
  practiceWeeks,
  readJournal as coreReadJournal,
  readSit as coreReadSit,
  Simulator,
  sealSvg,
  simulatedSit,
} from './wasm/pulse_wasm.js';
import { exampleSeals } from './lake/examples';
import type { Stretch } from './stretch';
import type { Theme } from './theme';
import type {
  Band,
  Cloud,
  JournalSummary,
  Measure,
  Opened,
  Picture,
  ReadSit,
  RevealFrame,
  Seal,
  SimPacket,
  SitAction,
  SitInput,
  SitPhase,
  SitSetup,
  Stroke,
  Weeks,
} from './types';

export function loadCore(): Promise<unknown> {
  return init();
}

export function open(sessionJson: string): Opened {
  return JSON.parse(openSit(sessionJson));
}

/** Checks a session file's bytes; throws the core's reason when they aren't a sit pulse can keep. */
export function readSit(bytes: Uint8Array): ReadSit {
  return JSON.parse(coreReadSit(bytes));
}

export function analysisVersion(): number {
  return coreAnalysisVersion();
}

/** The sit the first visit tells. */
export function exampleSit(): Opened {
  return JSON.parse(simulatedSit(7, 1200, '2026-12-17T06:40:00+09:00', 'zazen'));
}

/** One of the examples afloat, simulated again with its heart and breath; `n` counts from one. */
export function openExample(n: number): Opened {
  const { startedAt, practice, minutes } = exampleSeals()[n - 1]!.seal.caption;
  return JSON.parse(simulatedSit(n, minutes * 60, startedAt, practice));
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

/** The core's live sit: inputs in with the time, what to do out, and the scene drawn as strokes. */
export interface SitCore {
  handle(now: number, wall: string, input: SitInput, bytes?: Uint8Array): SitAction[];
  phase(): SitPhase;
  elapsed(now: number): number | null;
  glow(): number;
  frame(now: number, reduced: boolean): Stroke[];
  revealSecs(reduced: boolean): number;
  reveal(seal: Seal, t: number, reduced: boolean): RevealFrame;
  /** Frees the core's memory for this sit; the sit can't be used after. */
  release(): void;
}

export function liveSit(setup: SitSetup): SitCore {
  const sit = new LiveSit(JSON.stringify(setup));
  return {
    handle: (now, wall, input, bytes = new Uint8Array()) => JSON.parse(sit.handle(now, wall, input, bytes)),
    phase: () => JSON.parse(sit.phase()),
    elapsed: (now) => sit.elapsed(now) ?? null,
    glow: () => sit.glow(),
    frame: (now, reduced) => JSON.parse(sit.frame(now, reduced)),
    revealSecs: (reduced) => sit.revealSecs(reduced),
    reveal: (seal, t, reduced) => JSON.parse(sit.reveal(JSON.stringify(seal), t, reduced)),
    release: () => sit.free(),
  };
}

/** The core's simulated strap: the packets due by a time, and answers to commands. */
export interface SimCore {
  advance(until: number): SimPacket[];
  answer(command: Uint8Array): Uint8Array;
  release(): void;
}

export function simulator(seed: number): SimCore {
  const sim = new Simulator(seed);
  return {
    advance: (until) => JSON.parse(sim.advance(until)),
    answer: (command) => sim.answer(command),
    release: () => sim.free(),
  };
}

/** A journal, finished or not, as the session file it becomes; throws when it can't be read. */
export function assembleJournal(text: string, endedAt: string, note: string | null): string {
  return coreAssembleJournal(text, endedAt, note);
}

export function readJournal(text: string): JournalSummary {
  return JSON.parse(coreReadJournal(text));
}
