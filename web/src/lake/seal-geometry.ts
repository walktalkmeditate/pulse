import type { Seal, SealMark } from '../types';
import { smooth } from './camera';

// The core's own measures (pulse-core's seal.rs); a test holds these to what it draws.
export const BOUNDARY = 0.445;
export const START_GAP = 0.07;
export const SETTLING_REACH = 0.485;
const FIRST_RING = 0.392;
const INNERMOST_RING = 0.215;
const MAX_SPACING = 0.046;
const WIDEST = 3.8 / 300;
const IN_STEP = 1.45;
const TURN = Math.PI * 2;
const SETTLING_SECS = 34;

/** An in-breath on the seal: an arc at `radius`, in the seal's unit square. */
export interface Dash {
  radius: number;
  from: number;
  to: number;
  width: number;
  bold: boolean;
}

export interface Arc {
  radius: number;
  from: number;
  to: number;
}

export interface SealSoFar {
  boundary: Arc;
  guides: Arc[];
  dashes: Dash[];
  /** The line where the heart settled, `drawn` of the way out. */
  settling: { angle: number; inner: number; drawn: number } | null;
  movements: { radius: number; angle: number }[];
}

export function ringRadius(seal: Seal, ring: number): number {
  return FIRST_RING - ring * spacing(seal);
}

function spacing(seal: Seal): number {
  const gaps = seal.weights.length - 1;
  return gaps > 0 ? Math.min(MAX_SPACING, (FIRST_RING - INNERMOST_RING) / gaps) : MAX_SPACING;
}

export function ringOf(seal: Seal, t: number): number {
  return Math.min(Math.max(Math.floor(t / seal.ringSecs), 0), Math.max(seal.weights.length - 1, 0));
}

export function angleOf(seal: Seal, ring: number, t: number): number {
  return seal.startAngle + ((t - ring * seal.ringSecs) / seal.ringSecs) * TURN;
}

/** How wide a mark is drawn, in the seal's unit square: heavier on a ring where the heart beat faster, and in step. */
export function widthOf(seal: Seal, mark: SealMark): number {
  const widest = Math.min(WIDEST, 0.62 * spacing(seal));
  return (0.24 + 0.76 * (seal.weights[mark.ring] ?? 0)) * widest * (mark.stroke === 'inStep' ? IN_STEP : 1);
}

/** What the seal holds `until` seconds into its sit, the breath under way cut short. */
export function sealUntil(seal: Seal, until: number): SealSoFar {
  const dashes = seal.marks
    .filter((mark) => mark.start < until)
    .map((mark) => ({
      radius: ringRadius(seal, mark.ring),
      from: angleOf(seal, mark.ring, mark.start),
      to: angleOf(seal, mark.ring, Math.min(mark.end, until)),
      width: widthOf(seal, mark),
      bold: mark.stroke === 'inStep',
    }));
  const guides = seal.weights.flatMap((_, ring) => {
    const from = ring * seal.ringSecs;
    if (until <= from) return [];
    const to = Math.min(until, from + seal.ringSecs);
    return [{ radius: ringRadius(seal, ring), from: angleOf(seal, ring, from), to: angleOf(seal, ring, to) }];
  });
  const settled = seal.settling !== null && until > seal.settling ? seal.settling : null;
  const settledRing = settled === null ? 0 : ringOf(seal, settled);
  return {
    boundary: { radius: BOUNDARY, from: seal.startAngle + START_GAP, to: seal.startAngle + TURN - START_GAP },
    guides,
    dashes,
    settling:
      settled === null
        ? null
        : {
            angle: angleOf(seal, settledRing, settled),
            inner: ringRadius(seal, settledRing) - 0.025,
            drawn: smooth((until - settled) / SETTLING_SECS),
          },
    movements: seal.movements
      .filter((at) => at <= until)
      .map((at) => ({ radius: ringRadius(seal, ringOf(seal, at)) + 0.02, angle: angleOf(seal, ringOf(seal, at), at) })),
  };
}
