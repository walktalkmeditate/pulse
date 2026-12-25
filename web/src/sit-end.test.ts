// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { noteScreen, playReveal, simulatedEnd } from './sit-end';
import { SteppedClock } from './stepped-clock';
import type { RevealFrame, Seal } from './types';

const SEAL = { practice: 'zazen' } as Seal;

function reveal(secs: number) {
  const clock = new SteppedClock();
  const asked: number[] = [];
  const painted: RevealFrame[] = [];
  const sit = {
    revealSecs: () => secs,
    reveal: (_seal: Seal, t: number): RevealFrame => {
      asked.push(Number(t.toFixed(2)));
      return { strokes: [], develop: t };
    },
  };
  let done = false;
  const target = new EventTarget();
  void playReveal({ sit, seal: SEAL, clock, reduced: false, frames: (draw) => clock.every(100, draw), paint: (frame) => void painted.push(frame) }, target).then(() => {
    done = true;
  });
  return { clock, asked, painted, target, done: () => done };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

const KEYS = false;
const TOUCH = true;

function button(screen: HTMLElement, label: string): HTMLButtonElement {
  const found = [...screen.querySelectorAll('button')].find((b) => b.textContent === label);
  if (!found) throw new Error(`no ${label}`);
  return found;
}

describe('the reveal', () => {
  it('plays the scene’s ending from start to finish, then is done', async () => {
    // #given
    const { clock, asked, done } = reveal(0.35);
    // #when
    clock.advance(0.5);
    await settle();
    // #then
    expect([asked, done()]).toEqual([[0.1, 0.2, 0.3, 0.35], true]);
  });

  it('skips to its end on a key or a tap', async () => {
    // #given
    const { clock, asked, target, done } = reveal(8);
    clock.advance(0.2);
    // #when
    target.dispatchEvent(new Event('pointerdown'));
    await settle();
    // #then
    expect([asked, done()]).toEqual([[0.1, 0.2, 8], true]);
  });

  it('is the finished seal at once when there is nothing to play', async () => {
    // #given
    const { clock, asked, done } = reveal(0);
    // #when
    clock.advance(0.1);
    await settle();
    // #then
    expect([asked, done()]).toEqual([[0], true]);
  });
});

describe('the note', () => {
  it('asks for a word about the sit, and keeps it on Enter', () => {
    // #given
    const notes: (string | null)[] = [];
    const screen = noteScreen('Thursday 17 December 2026 · 6:40 am · zazen · 1 min', (note) => void notes.push(note), KEYS);
    const field = screen.querySelector('input');
    // #when
    if (field) field.value = '  rain on the roof ';
    field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    // #then
    expect([screen.textContent?.includes('A word about this sit?'), notes]).toEqual([true, ['rain on the roof']]);
  });

  it('keeps no note on Esc, or when the word is blank', () => {
    // #given
    const notes: (string | null)[] = [];
    const escaped = noteScreen('', (note) => void notes.push(note), KEYS);
    const blank = noteScreen('', (note) => void notes.push(note), KEYS);
    // #when
    escaped.querySelector('input')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    blank.querySelector('input')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    // #then
    expect(notes).toEqual([null, null]);
  });
});

describe('the note on a touch screen', () => {
  it('keeps the word on Save, and none on Skip', () => {
    // #given
    const notes: (string | null)[] = [];
    const saved = noteScreen('', (note) => void notes.push(note), TOUCH);
    const skipped = noteScreen('', (note) => void notes.push(note), TOUCH);
    const field = saved.querySelector('input');
    if (field) field.value = ' rain on the roof ';
    // #when
    button(saved, 'Save').click();
    button(skipped, 'Skip').click();
    // #then
    expect(notes).toEqual(['rain on the roof', null]);
  });

  it('names Enter and Esc only on a screen with keys', () => {
    // #given
    const keys = noteScreen('', () => {}, KEYS);
    const touch = noteScreen('', () => {}, TOUCH);
    // #when
    const said = [keys, touch].map((screen) => screen.textContent?.includes('Enter to save · Esc to skip'));
    // #then
    expect(said).toEqual([true, false]);
  });
});

describe('the end of a simulated sit', () => {
  it('says it isn’t kept, and offers its seal and another sit', () => {
    // #given
    const done: string[] = [];
    const screen = simulatedEnd({
      png: () => void done.push('png'),
      again: () => void done.push('again'),
      home: () => void done.push('home'),
    });
    // #when
    button(screen, 'seal as PNG').click();
    button(screen, 'Begin a sit').click();
    // #then
    expect([screen.textContent?.includes('This was a simulated sit; it isn’t kept.'), done]).toEqual([true, ['png', 'again']]);
  });

  it('offers a way back to all sits', () => {
    // #given
    const done: string[] = [];
    const screen = simulatedEnd({
      png: () => void done.push('png'),
      again: () => void done.push('again'),
      home: () => void done.push('home'),
    });
    // #when
    button(screen, '← all sits').click();
    // #then
    expect(done).toEqual(['home']);
  });
});
