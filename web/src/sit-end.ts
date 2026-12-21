import type { Clock } from './clock';
import { el, picture } from './dom';
import type { RevealFrame, Seal } from './types';

export interface RevealDeps {
  sit: { revealSecs(reduced: boolean): number; reveal(seal: Seal, t: number, reduced: boolean): RevealFrame };
  seal: Seal;
  clock: Clock;
  reduced: boolean;
  frames: (draw: () => void) => () => void;
  paint: (frame: RevealFrame) => void;
}

/**
 * Plays the scene's ending into the finished sit's seal; a key or a tap on
 * `skipFrom` skips to its end. Resolves once the seal is drawn whole.
 */
export function playReveal(deps: RevealDeps, skipFrom: EventTarget): Promise<void> {
  const { sit, seal, clock, reduced } = deps;
  const total = sit.revealSecs(reduced);
  const start = clock.now();
  return new Promise((resolve) => {
    let stop = () => {};
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      deps.paint(sit.reveal(seal, total, reduced));
      stop();
      skipFrom.removeEventListener('keydown', finish);
      skipFrom.removeEventListener('pointerdown', finish);
      resolve();
    };
    skipFrom.addEventListener('keydown', finish);
    skipFrom.addEventListener('pointerdown', finish);
    stop = deps.frames(() => {
      const t = Math.min(clock.now() - start, total);
      if (t >= total) finish();
      else deps.paint(sit.reveal(seal, t, reduced));
    });
  });
}

/** The finished sit's seal and caption, and "A word about this sit?": Enter keeps the word, Esc keeps none. */
export function noteScreen(sealSvg: string, caption: string, done: (note: string | null) => void): HTMLElement {
  const field = el('input', { type: 'text', class: 'note-field', 'aria-label': 'A word about this sit' });
  let answered = false;
  const answer = (note: string | null) => {
    if (answered) return;
    answered = true;
    done(note);
  };
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') answer(field.value.trim() || null);
    else if (event.key === 'Escape') answer(null);
  });
  return el(
    'div',
    { class: 'sit-screen sit-end' },
    picture(sealSvg, 'end-seal'),
    el('p', { class: 'end-caption' }, caption),
    el('p', {}, 'A word about this sit?'),
    field,
    el('p', { class: 'small' }, 'Enter to save · Esc to skip'),
  );
}

/** How a simulated sit ends: not kept, with its seal to keep as a picture, and another sit. */
export function simulatedEnd(sealSvg: string, actions: { png(): void; again(): void }): HTMLElement {
  const png = el('button', { class: 'link', type: 'button' }, 'seal as PNG');
  png.addEventListener('click', actions.png);
  const again = el('button', { class: 'begin', type: 'button' }, 'Begin a sit');
  again.addEventListener('click', actions.again);
  return el(
    'div',
    { class: 'sit-screen sit-end' },
    picture(sealSvg, 'end-seal'),
    el('p', {}, 'This was a simulated sit; it isn’t kept.'),
    el('p', { class: 'actions' }, png, ' ', again),
  );
}
