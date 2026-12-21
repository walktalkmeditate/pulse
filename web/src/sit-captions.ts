import { lengthText } from './choices';
import type { SitPhase, StreamSet } from './types';

export type Choice = 'begin' | 'continue' | 'stop';

/** What the sit screen says in a phase, and the buttons it offers. */
export interface Caption {
  lines: string[];
  choices: Choice[];
}

export interface About {
  practice: string;
  minutes: number | null;
  simulated: boolean;
  touch: boolean;
}

/** The sit screen's words for `phase`, as the CLI's sit screen says them; nothing while sitting. */
export function captionFor(phase: SitPhase, about: About): Caption {
  switch (phase.phase) {
    case 'listening':
      return {
        lines: [
          'listening for your heart…',
          ...(phase.contactHint ? ['no skin contact yet. wet the strap’s electrodes and wait a moment.'] : []),
        ],
        choices: ['stop'],
      };
    case 'startingStreams':
      return { lines: ['waking the strap’s sensors…'], choices: ['stop'] };
    case 'streamsUnavailable':
      return { lines: [`the strap didn’t start ${missing(phase.available)}.`], choices: ['continue', 'stop'] };
    case 'arrival':
      return {
        lines: [
          arrivalLine(about.practice, about.minutes, phase.streams, about.simulated),
          ...(about.touch ? ['Keep this page open; the screen will stay on.'] : []),
        ],
        choices: ['begin', 'stop'],
      };
    default:
      return { lines: [], choices: [] };
  }
}

/** "zazen · 20 min", with what the strap isn't recording, as the CLI writes it. */
export function arrivalLine(practice: string, minutes: number | null, streams: StreamSet, simulated: boolean): string {
  const recording = streams.ecg
    ? streams.acc
      ? ''
      : ' · no breath sensing'
    : streams.acc
      ? ' · no ECG'
      : ' · heartbeats only';
  return `${practice} · ${lengthText(minutes)}${recording}${simulated ? ' · simulated' : ''}`;
}

/** Elapsed seconds as "7:50". */
export function clockText(secs: number): string {
  const total = Math.max(0, Math.floor(secs));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function missing(available: StreamSet): string {
  if (!available.ecg && !available.acc) return 'ECG or breath sensing';
  if (available.ecg && !available.acc) return 'breath sensing';
  if (!available.ecg && available.acc) return 'ECG';
  return 'anything it was missing';
}
