import { el } from '../dom';
import { clamp } from './camera';
import type { Layer, Scene } from './lake';
import { moonSaid } from './moon';
import { moonOnScreen, moonPlace } from './water';

const MOON_GAP = 16;
const FOOT_ROOM = 34;
const EDGE = 16;

/** Moves words to a point on the screen, centered under it but never past an edge. */
export function putBeside(words: HTMLElement, x: number, y: number, alpha: number): void {
  words.style.transform = `translate(max(${EDGE}px, min(${x.toFixed(1)}px - 50%, 100vw - 100% - ${EDGE}px)), ${y.toFixed(1)}px)`;
  words.style.opacity = alpha.toFixed(2);
}

/** Tonight's moon in words, under the moon while the camera is low enough to see it. */
export class MoonCaption implements Layer {
  readonly element: HTMLElement;
  shown = true;

  constructor(today: Date) {
    this.element = el('p', { class: 'moon-caption' }, `Tonight, ${moonSaid(today)}`);
  }

  over({ view, frame }: Scene): void {
    const moon = moonPlace(frame);
    const at = moonOnScreen(view, frame, moon);
    const low = clamp((24 - view.pitch) / 8, 0, 1);
    putBeside(this.element, at.x, at.y + moon.radius * frame.focal + MOON_GAP, this.shown ? low : 0);
  }
}

/** Puts words below the seal around the stone, `reach` lake units from its middle. */
export function putUnderSeal(words: HTMLElement, { view, frame }: Scene, reach: number, alpha: number): void {
  const below = view.cy * frame.height + (reach * frame.focal) / view.dist;
  putBeside(words, view.cx * frame.width, Math.min(frame.height - FOOT_ROOM, below), alpha);
}
