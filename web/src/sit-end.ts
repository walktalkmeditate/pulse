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

/**
 * The finished sit's seal and caption, and "A word about this sit?": Save or
 * Enter keeps the word, Skip or Esc keeps none. Enter and Esc are named only
 * where there are keys.
 */
export function noteScreen(sealSvg: string, caption: string, done: (note: string | null) => void, touch: boolean): HTMLElement {
  const field = el('input', { type: 'text', class: 'note-field', 'aria-label': 'A word about this sit' });
  let answered = false;
  const answer = (note: string | null) => {
    if (answered) return;
    answered = true;
    done(note);
  };
  const written = () => field.value.trim() || null;
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') answer(written());
    else if (event.key === 'Escape') answer(null);
  });
  const save = el('button', { class: 'begin', type: 'button' }, 'Save');
  save.addEventListener('click', () => answer(written()));
  const skip = el('button', { class: 'link', type: 'button' }, 'Skip');
  skip.addEventListener('click', () => answer(null));
  return el(
    'div',
    { class: 'sit-screen sit-end' },
    picture(sealSvg, 'end-seal'),
    el('p', { class: 'end-caption' }, caption),
    el('p', {}, 'A word about this sit?'),
    field,
    el('p', { class: 'actions' }, save, ' ', skip),
    ...(touch ? [] : [el('p', { class: 'small' }, 'Enter to save · Esc to skip')]),
  );
}

/** How a simulated sit ends: not kept, with its seal to keep as a picture, another sit, and the way back to all sits. */
export function simulatedEnd(sealSvg: string, actions: { png(): void; again(): void; home(): void }): HTMLElement {
  const png = el('button', { class: 'link', type: 'button' }, 'seal as PNG');
  png.addEventListener('click', actions.png);
  const again = el('button', { class: 'begin', type: 'button' }, 'Begin a sit');
  again.addEventListener('click', actions.again);
  const home = el('button', { class: 'link', type: 'button' }, '← all sits');
  home.addEventListener('click', actions.home);
  return el(
    'div',
    { class: 'sit-screen sit-end' },
    picture(sealSvg, 'end-seal'),
    el('p', {}, 'This was a simulated sit; it isn’t kept.'),
    el('p', { class: 'actions' }, png, ' ', again),
    el('p', {}, home),
  );
}
