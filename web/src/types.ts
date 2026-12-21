// The shapes pulse's core sends as JSON: index entries from `pulse open`, and
// what pulse-wasm returns when a sit is opened or drawn.

export type Measure = { measured: number } | 'tooShort' | 'noBreathData' | 'noSettlingPoint';

export interface Summary {
  analysisVersion: number;
  startedAt: string;
  practice: string;
  durationSecs: number;
  meanHeartRate: Measure;
  settlingSecs: Measure;
  breathRate: Measure;
  rmssdMs: Measure;
}

export interface Caption {
  minutes: number;
  practice: string;
  startedAt: string;
  note: string | null;
}

export interface Seal {
  practice: string;
  caption: Caption;
  ringSecs: number;
  startAngle: number;
  marks: SealMark[];
  settling: number | null;
  movements: number[];
}

/** One stroke the seal draws on a ring: a breath's dash, bold when in step, or an arc of the heart. */
export interface SealMark {
  ring: number;
  start: number;
  end: number;
  stroke: 'breath' | 'inStep' | 'heart';
}

export interface Row {
  label: string;
  value: string;
  explanation: string;
}

export interface Legend {
  radius: number;
  start: number;
  sweep: number;
}

export interface Listed {
  file: string;
  summary: Summary;
  seal: Seal;
  /** Heart rate in each 30 s of the first 20 minutes; null where there is none. */
  curve: (number | null)[];
}

/** A session file checked for keeping: its id, the name it is kept under, and what a list keeps of it. */
export interface ReadSit {
  id: string;
  name: string;
  summary: Summary;
  seal: Seal;
  curve: (number | null)[];
}

/** What an import added, skipped as already there, and couldn't read. */
export interface ImportReport {
  added: string[];
  skipped: number;
  invalid: { name: string; reason: string }[];
}

export interface Listing {
  sits: Listed[];
  problems: string[];
}

export interface Opened {
  summary: Summary;
  rows: Row[];
  seal: Seal;
  legend: Legend;
  rings: RingSpan[];
  reading: Reading;
}

/** Where a ring lies on the seal (unit square) and which seconds it holds. */
export interface RingSpan {
  radius: number;
  reach: number;
  from: number;
  to: number;
}

export interface Breath {
  start: number;
  inhale: number;
  exhale: number | null;
  inStep: boolean;
}

export interface Beat {
  at: number;
  rrMs: number;
  corrected: boolean;
}

export type Span = [number, number];

export interface Reading {
  duration: number;
  ringSecs: number;
  heart: Span[];
  breath: Span[];
  beats: Beat[];
  breaths: Breath[];
  movements: Span[];
  lowSignal: Span[];
  heartGaps: Span[];
  motionGaps: Span[];
  inStep: Span[];
  settling: number | null;
  wobble: unknown;
}

/** Seconds `from`..`to` of the sit run from `left` to `right` in the picture's viewBox. */
export interface Scale {
  from: number;
  to: number;
  left: number;
  right: number;
}

export interface Picture {
  svg: string;
  scale: Scale;
}

export interface Cloud {
  svg: string;
  range: [number, number] | null;
}

export type MissingKind = 'tooShort' | 'noBreathData' | 'noSettlingPoint';

export interface Weeks {
  dots: { startedAt: string; value: number }[];
  line: { week: string; median: number; count: number }[][];
  missing: { startedAt: string; kind: MissingKind }[];
}

export interface Band {
  median: number;
  low: number;
  high: number;
}
