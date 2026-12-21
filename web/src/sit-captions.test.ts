import { describe, expect, it } from 'vitest';
import { arrivalLine, captionFor, clockText } from './sit-captions';

const ABOUT = { practice: 'zazen', minutes: 20, simulated: false, touch: false };
const BOTH = { ecg: true, acc: true };

describe('what the sit screen says', () => {
  it('says what the strap is doing before the sit, in the CLI’s words', () => {
    // #given
    const phases = [
      { phase: 'listening', contactHint: false },
      { phase: 'listening', contactHint: true },
      { phase: 'startingStreams' },
      { phase: 'streamsUnavailable', available: { ecg: true, acc: false } },
    ] as const;
    // #when
    const captions = phases.map((phase) => captionFor(phase, ABOUT));
    // #then
    expect(captions).toEqual([
      { lines: ['listening for your heart…'], choices: ['stop'] },
      {
        lines: ['listening for your heart…', 'no skin contact yet. wet the strap’s electrodes and wait a moment.'],
        choices: ['stop'],
      },
      { lines: ['waking the strap’s sensors…'], choices: ['stop'] },
      { lines: ['the strap didn’t start breath sensing.'], choices: ['continue', 'stop'] },
    ]);
  });

  it('names the sit at arrival, with Begin, and asks a touch screen to keep the page open', () => {
    // #given
    const arrival = { phase: 'arrival', streams: BOTH } as const;
    // #when
    const captions = [captionFor(arrival, ABOUT), captionFor(arrival, { ...ABOUT, touch: true })];
    // #then
    expect(captions).toEqual([
      { lines: ['zazen · 20 min'], choices: ['begin', 'stop'] },
      { lines: ['zazen · 20 min', 'Keep this page open; the screen will stay on.'], choices: ['begin', 'stop'] },
    ]);
  });

  it('says nothing while sitting', () => {
    // #given
    const sitting = { phase: 'sitting', streams: BOTH } as const;
    // #when
    const caption = captionFor(sitting, ABOUT);
    // #then
    expect(caption).toEqual({ lines: [], choices: [] });
  });

  it('writes the arrival line as the CLI does, saying what isn’t recorded, and a simulated strap', () => {
    // #given
    const cases = [
      arrivalLine('zazen', null, BOTH, false),
      arrivalLine('metta', 30, { ecg: false, acc: false }, false),
      arrivalLine('breath', 10, { ecg: true, acc: false }, false),
      arrivalLine('breath', 10, { ecg: false, acc: true }, true),
    ];
    // #when
    const lines = cases;
    // #then
    expect(lines).toEqual([
      'zazen · open-ended',
      'metta · 30 min · heartbeats only',
      'breath · 10 min · no breath sensing',
      'breath · 10 min · no ECG · simulated',
    ]);
  });

  it('shows elapsed time as minutes and seconds', () => {
    // #given
    const times = [0, 59.9, 470.2, 3725];
    // #when
    const shown = times.map(clockText);
    // #then
    expect(shown).toEqual(['0:00', '0:59', '7:50', '62:05']);
  });
});
