import { frameOf, viewAt } from './camera';
import type { Scene } from './lake';
import { LOOKS } from './looks';
import { Rings } from './rings';

/** One frame of the lake for tests, seen from home on a wide screen unless told otherwise. */
export function madeScene(over: Partial<Scene> = {}): Scene {
  const frame = over.frame ?? frameOf(1440, 900);
  return {
    pen: document.createElement('canvas').getContext('2d')!,
    density: 1,
    view: viewAt('home', frame),
    frame,
    look: LOOKS.dark,
    now: 1,
    dt: 1 / 60,
    reduced: false,
    rings: new Rings(),
    waves: [],
    stir: 0,
    breath: 0.5,
    lantern: 1,
    idle: 0,
    ...over,
  };
}
