import { clamp, type Place, type ScrollMix, smooth } from './lake/camera';
import { counted } from './spoken';

/** One part of the first visit: where the camera stands, what is said, and how far into the sit it is by then. */
export interface Part {
  place: Place;
  title: string;
  words: string;
  /** Seconds into the example sit. */
  until: number;
}

const WHOLE_SIT = 1200;

export const STORY: Part[] = [
  {
    place: 'arrival',
    title: 'Every sit leaves a seal.',
    words: 'pulse listens to your heart and breath while you meditate, and draws what they did.',
    until: 760,
  },
  {
    place: 'bell',
    title: 'A bell, and you sit.',
    words:
      'The seal opens where the hour hand stood when you began. This sit began at twenty to seven in the morning.',
    until: 0,
  },
  {
    place: 'breath',
    title: 'Each in-breath leaves a dash.',
    words:
      'The space after it is the out-breath. One ring holds five minutes, and the rings are written from the outside in.',
    until: 290,
  },
  {
    place: 'settling',
    title: 'Your heart slows.',
    words:
      'A ring is heavier while your heart beats faster, and thinner as it rests. The long line marks the moment it settled.',
    until: 405,
  },
  {
    place: 'moving',
    title: 'You shift a knee.',
    words: 'That’s part of the sit too. It stays as a small dot, and the breathing goes on around it.',
    until: 450,
  },
  {
    place: 'inStep',
    title: 'Heart and breath keep time.',
    words:
      'A resting heart quickens on the in-breath and slows on the out-breath. Where the two move together the dashes are bold, and in this sit that’s nearly everywhere.',
    until: 930,
  },
  {
    place: 'close',
    title: 'The bell again.',
    words: 'Twenty minutes, on one small seal. Nothing is scored, and no seal is better than another.',
    until: WHOLE_SIT,
  },
  {
    place: 'gather',
    title: 'They gather.',
    words:
      'One seal for each sit, in the ink of its practice. Recent ones float close by, and older ones drift toward the far shore. Touch one to look into it.',
    until: WHOLE_SIT,
  },
  { place: 'end', title: 'Come and sit.', words: '', until: WHOLE_SIT },
];

/** Where a scroll position lies between the parts, each at rest at its own `at`. */
export function scrollMix(stops: { place: Place; at: number }[], y: number): ScrollMix {
  const last = stops.length - 2;
  const next = stops.findIndex((stop, i) => i > 0 && stop.at > y);
  const from = next === -1 ? last : next - 1;
  const [a, b] = [stops[from]!, stops[from + 1]!];
  return { from: a.place, to: b.place, at: clamp((y - a.at) / Math.max(1, b.at - a.at), 0, 1) };
}

/** Seconds into the sit at a scroll position; on arrival it is `living`, the sit's own moment. */
export function storyMoment({ from, to, at }: ScrollMix, living: number): number {
  const until = (place: Place) => (place === 'arrival' ? living : STORY.find((part) => part.place === place)!.until);
  return until(from) + (until(to) - until(from)) * smooth((at - 0.05) / 0.85);
}

export function minutesIn(secs: number): string {
  if (secs >= WHOLE_SIT) return 'twenty minutes';
  const minutes = Math.round(secs / 60);
  return minutes < 1 ? 'the first breath' : `${counted(minutes, 'minute')} in`;
}
