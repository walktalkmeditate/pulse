import type { HeartPoint } from './heart-curve';
import { moonWas } from './lake/moon';
import { capital, counted, lengthWords, numberWords, practiceWords } from './spoken';
import type { Opened, Seal, Summary } from './types';
import { MONTHS } from './wall';

/** "twenty minutes of the breath". */
export function sitWords({ durationSecs, practice }: Pick<Summary, 'durationSecs' | 'practice'>): string {
  const length = durationSecs < 60 ? 'less than a minute' : lengthWords(Math.round(durationSecs / 60));
  return `${length} of ${practiceWords(practice)}`;
}

/** The same, for a seal whose sit isn't at hand. */
export function sealWords({ caption: { minutes, practice } }: Seal): string {
  return sitWords({ durationSecs: minutes * 60, practice });
}

/** "December 16" in the sit's own local date, with the year when it isn't this one. */
export function dayWords(startedAt: string, today: Date): string {
  const [year, month, day] = startedAt.slice(0, 10).split('-').map(Number) as [number, number, number];
  return `${MONTHS[month - 1]} ${day}${year === today.getFullYear() ? '' : `, ${year}`}`;
}

/** What is said of a sit whose seal has been opened into a line. */
export interface LookWords {
  title: string;
  story: string;
  /** How to read the line. */
  reading: string;
}

export function lookWords(opened: Opened, today: Date): LookWords {
  const { summary } = opened;
  const day = `${dayWords(summary.startedAt, today)}, and the moon was ${moonWas(new Date(summary.startedAt))}.`;
  return { title: `${capital(sitWords(summary))}.`, story: [day, ...happened(opened)].join(' '), reading: howToRead(opened) };
}

/** Words for a sit nobody sat. */
export function exampleWords(opened: Opened): LookWords {
  const story = ['An example, from pulse’s simulated strap.', ...happened(opened)].join(' ');
  return { title: `${capital(sitWords(opened.summary))}.`, story, reading: howToRead(opened) };
}

function happened({ seal: { settling, movements } }: Opened): string[] {
  const settled = settling === null ? null : `your heart settled ${settling < 60 ? 'in the first minute' : `after ${minutes(settling)}`}`;
  const moved = movements.length === 0 ? null : `you moved ${times(movements.length)}`;
  const events = [settled, moved].filter((event) => event !== null);
  return events.length === 0 ? [] : [`${capital(events.join(', and '))}.`];
}

function howToRead({ reading, seal }: Opened): string {
  const [heard, breathed, settled] = [reading.beats.length > 2, reading.breaths.length > 0, seal.settling !== null];
  if (heard && breathed) {
    return `Your heart above, in a band as wide as each breath swayed it. Your breath is beneath${settled ? ', and the red mark is where you settled' : ''}.`;
  }
  if (heard) return `Your heart, in a band as wide as it swayed.${settled ? ' The red mark is where you settled.' : ''}`;
  return breathed ? 'Your breath, a dash for each in-breath.' : '';
}

/** "Eight minutes in, about 62 beats a minute". */
export function momentWords(at: number, heart: HeartPoint | null): string {
  const when = at < 60 ? 'In the first minute' : `${capital(minutes(at))} in`;
  return heart ? `${when}, about ${Math.round(heart.mean)} beats a minute` : when;
}

function minutes(secs: number): string {
  return counted(Math.floor(secs / 60), 'minute');
}

function times(n: number): string {
  return ['', 'once', 'twice'][n] ?? `${numberWords(n)} times`;
}
