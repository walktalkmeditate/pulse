import type { Seal, SealMark } from '../types';
import examples from './examples.json';
import type { Afloat } from './floating';

export function exampleId(n: number): string {
  return `example ${n}`;
}

/**
 * Seals of simulated sits, for a lake nobody has sat by yet. The file is
 * printed by pulse-core's `lake_examples`, each mark as its ring, start, end,
 * and 1 where heart and breath were in step.
 */
export function exampleSeals(): Afloat[] {
  return examples.map(({ practice, startedAt, minutes, marks, ...rest }, i) => {
    const seal: Seal = {
      ...rest,
      practice,
      caption: { practice, startedAt, minutes, note: null },
      marks: marks.map(([ring, start, end, inStep]): SealMark => ({
        ring: ring!,
        start: start!,
        end: end!,
        stroke: inStep === 1 ? 'inStep' : 'breath',
      })),
    };
    return { id: exampleId(i + 1), seal };
  });
}
