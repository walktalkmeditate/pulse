// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { type ScreenSit, sitScreen } from './sit-screen';
import { SteppedClock } from './stepped-clock';
import type { SitPhase, Stroke } from './types';

const BOTH = { ecg: true, acc: true };
const STROKES: Stroke[] = [{ d: 'M0 0L1 1', width: 0.01, alpha: 1, fill: null, band: null }];

class FakeSit implements ScreenSit {
  now: SitPhase = { phase: 'listening', contactHint: false };
  entered = 0;
  quit_ = 0;
  gone: number | null = null;
  picks = 0;
  /** What the next pick comes to; it stays unsettled while null. */
  picked: 'back' | 'closed' | 'failed' | null = 'closed';
  phase(): SitPhase {
    return this.now;
  }
  elapsed(): number | null {
    return this.now.phase === 'sitting' ? 470 : null;
  }
  glowing = 0.75;
  glow(): number {
    return this.glowing;
  }
  frame(): Stroke[] {
    return STROKES;
  }
  enter(): void {
    this.entered += 1;
  }
  quit(): void {
    this.quit_ += 1;
  }
  lostStrap(): number | null {
    return this.gone;
  }
  pickStrap(): Promise<'back' | 'closed' | 'failed'> {
    this.picks += 1;
    const answer = this.picked;
    return answer === null ? new Promise(() => {}) : Promise.resolve(answer);
  }
}

/** Lets a pick's answer reach the screen. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

function screen(scene: 'corona' | 'darkroom' = 'corona', touch = false) {
  const clock = new SteppedClock();
  const sit = new FakeSit();
  const calls: string[] = [];
  const drawn: [Stroke[], number | null][] = [];
  const view = sitScreen({
    sit,
    clock,
    about: { practice: 'zazen', minutes: 20, simulated: false, touch },
    scene,
    reduced: false,
    frames: (draw) => clock.every(33, draw),
    draw: (strokes, glow) => void drawn.push([strokes, glow]),
    beat: () => void calls.push('beat'),
    begin: () => void calls.push('begin'),
    stop: () => void calls.push('stop'),
  });
  document.body.replaceChildren(view.element);
  const step = (secs = 0.05) => clock.advance(secs);
  const text = (selector: string) => view.element.querySelector(selector)?.textContent ?? null;
  const press = (key: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key }));
  const click = (label: string) => {
    const button = [...view.element.querySelectorAll('button')].find((b) => b.textContent === label);
    if (!button) throw new Error(`no ${label}`);
    button.click();
  };
  const corner = () => view.element.querySelector<HTMLElement>('.sit-corner');
  const lost = () => {
    const line = view.element.querySelector<HTMLElement>('.sit-lost');
    return line && !line.hidden ? line.textContent : null;
  };
  return { view, sit, calls, drawn, step, text, press, click, corner, lost, clock };
}

describe('the sit screen', () => {
  it('says what the strap is doing, then names the sit with Begin at arrival', () => {
    // #given
    const { sit, step, text, click, calls } = screen();
    step();
    const listening = text('.sit-captions');
    // #when
    sit.now = { phase: 'arrival', streams: BOTH };
    step();
    click('Begin');
    // #then
    expect([listening, text('.sit-captions'), calls]).toEqual(['listening for your heart…Stop', 'zazen · 20 minBeginStop', ['begin']]);
  });

  it('begins on Enter at arrival, and carries on with Enter when a stream didn’t start', () => {
    // #given
    const { sit, step, press, calls } = screen();
    sit.now = { phase: 'streamsUnavailable', available: { ecg: true, acc: false } };
    step();
    press('Enter');
    // #when
    sit.now = { phase: 'arrival', streams: BOTH };
    step();
    press('Enter');
    // #then
    expect([sit.entered, calls]).toEqual([1, ['begin']]);
  });

  it('leaves Enter on a focused button to the button: Stop stops without carrying on first', () => {
    // #given
    const { sit, step, view, calls } = screen();
    sit.now = { phase: 'streamsUnavailable', available: { ecg: true, acc: false } };
    step();
    const stop = [...view.element.querySelectorAll('button')].find((b) => b.textContent === 'Stop');
    // #when
    stop?.focus();
    stop?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    stop?.click();
    // #then
    expect([sit.entered, calls]).toEqual([0, ['stop']]);
  });

  it('shows only the scene while sitting', () => {
    // #given
    const { sit, step, text, corner, drawn } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    // #when
    step(0.1);
    // #then
    expect([text('.sit-captions'), corner()?.hidden, drawn.at(-1)]).toEqual(['', true, [STROKES, null]]);
  });

  it('shows the time and "end the sit" for three seconds on a key or a tap', () => {
    // #given
    const { sit, step, press, corner, view, text } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    step();
    // #when
    press('a');
    step();
    const shown = [corner()?.hidden, text('.sit-corner')];
    step(3.1);
    const after = corner()?.hidden;
    view.element.dispatchEvent(new Event('pointerdown'));
    // #then
    expect([shown, after, corner()?.hidden]).toEqual([[false, '7:50 · end the sit'], true, false]);
  });

  it('ends the sit only on a second step: "end the sit", or Enter while it shows', () => {
    // #given
    const { sit, step, press, click } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    step();
    // #when
    press('Enter');
    const afterFirst = sit.quit_;
    press('Enter');
    click('end the sit');
    // #then
    expect([afterFirst, sit.quit_]).toEqual([0, 2]);
  });

  it('carries on when Esc leaves fullscreen', () => {
    // #given
    const { sit, step, press } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    step();
    // #when
    press('Escape');
    press('Escape');
    // #then
    expect(sit.quit_).toBe(0);
  });

  it('stops on q wherever Stop is offered, as in the terminal', () => {
    // #given
    const { sit, step, press, calls } = screen();
    const before: SitPhase[] = [
      { phase: 'listening', contactHint: false },
      { phase: 'startingStreams' },
      { phase: 'streamsUnavailable', available: { ecg: true, acc: false } },
      { phase: 'arrival', streams: BOTH },
    ];
    // #when
    for (const phase of before) {
      sit.now = phase;
      step();
      press('q');
    }
    // #then
    expect(calls).toEqual(['stop', 'stop', 'stop', 'stop']);
  });

  it('ends the sit on a second q, as on a second Enter: the first shows the corner', () => {
    // #given
    const { sit, step, press, corner } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    step();
    // #when
    press('q');
    const afterFirst = [sit.quit_, corner()?.hidden];
    press('q');
    // #then
    expect([afterFirst, sit.quit_]).toEqual([[0, false], 1]);
  });

  it('says the strap is gone, offering to reconnect, once it has been gone 30 seconds, and not once it’s back', () => {
    // #given
    const { sit, step, lost } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    sit.gone = 29;
    step();
    const early = lost();
    // #when
    sit.gone = 30;
    step();
    const said = lost();
    sit.gone = null;
    step();
    // #then
    expect([early, said, lost()]).toEqual([null, 'the strap is gone · reconnect', null]);
  });

  it('reconnects on r, or on "reconnect", while the strap is gone', async () => {
    // #given
    const { sit, step, press, click } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    sit.gone = 45;
    step();
    // #when
    press('r');
    await settle();
    step();
    click('reconnect');
    // #then
    expect(sit.picks).toBe(2);
  });

  it('says the strap won’t reconnect in this tab, and offers to end the sit, when a pick fails', async () => {
    // #given
    const { sit, step, press, lost, view } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    sit.gone = 45;
    sit.picked = 'failed';
    step();
    // #when
    press('r');
    await settle();
    step();
    const said = lost();
    view.element.querySelector<HTMLButtonElement>('.sit-lost button')?.click();
    // #then
    expect([said, sit.quit_]).toEqual(['the strap won’t reconnect in this tab · end the sit', 1]);
  });

  it('still offers to reconnect when the picker is closed without a strap', async () => {
    // #given
    const { sit, step, press, lost } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    sit.gone = 45;
    sit.picked = 'closed';
    step();
    // #when
    press('r');
    await settle();
    step();
    // #then
    expect(lost()).toBe('the strap is gone · reconnect');
  });

  it('says it’s reconnecting while a pick is under way, and opens no second picker', () => {
    // #given
    const { sit, step, press, lost } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    sit.gone = 45;
    sit.picked = null;
    step();
    // #when
    press('r');
    press('r');
    step();
    // #then
    expect([lost(), sit.picks]).toEqual(['reconnecting to the strap…', 1]);
  });

  it('leaves r to show the corner while the strap is there', () => {
    // #given
    const { sit, step, press, corner } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    step();
    // #when
    press('r');
    // #then
    expect([sit.picks, corner()?.hidden]).toEqual([0, false]);
  });

  it('stops before the sit begins when asked', () => {
    // #given
    const { step, click, calls } = screen();
    step();
    // #when
    click('Stop');
    // #then
    expect(calls).toEqual(['stop']);
  });

  it('asks a touch screen to keep the page open at arrival', () => {
    // #given
    const { sit, step, text } = screen('corona', true);
    // #when
    sit.now = { phase: 'arrival', streams: BOTH };
    step();
    // #then
    expect(text('.sit-captions')).toBe('zazen · 20 minKeep this page open; the screen will stay on.BeginStop');
  });

  it('glows Darkroom’s dot with the heart while sitting', () => {
    // #given
    const { sit, step, drawn } = screen('darkroom');
    // #when
    sit.now = { phase: 'sitting', streams: BOTH };
    step(0.1);
    // #then
    expect(drawn.at(-1)).toEqual([STROKES, 0.75]);
  });

  it('beats once for each time the heart’s glow rises, before the sit and during it', () => {
    // #given
    const { sit, step, calls } = screen();
    // #when
    for (const glow of [0.1, 0.9, 0.7, 0.4]) {
      sit.glowing = glow;
      step(0.034);
    }
    sit.now = { phase: 'sitting', streams: BOTH };
    for (const glow of [0.95, 0.5]) {
      sit.glowing = glow;
      step(0.034);
    }
    // #then
    expect(calls).toEqual(['beat', 'beat']);
  });

  it('writes in light ink over the dark, whatever the page’s theme', () => {
    // #given
    const { sit, step, view } = screen('darkroom');
    step();
    const before = view.element.classList.contains('over-dark');
    // #when
    sit.now = { phase: 'sitting', streams: BOTH };
    step();
    // #then
    expect([before, view.element.classList.contains('over-dark')]).toEqual([false, true]);
  });

  it('leaves only the scene for the reveal once put away, even with the corner showing', () => {
    // #given
    const { view, sit, step, press, corner } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    step();
    press('t');
    // #when
    view.destroy();
    // #then
    expect(corner()?.hidden).toBe(true);
  });

  it('stops drawing and listening once it is put away', () => {
    // #given
    const { view, sit, step, press, drawn } = screen();
    sit.now = { phase: 'sitting', streams: BOTH };
    step();
    const before = drawn.length;
    // #when
    view.destroy();
    step(1);
    press('Enter');
    press('Enter');
    // #then
    expect([drawn.length, sit.quit_]).toEqual([before, 0]);
  });
});
