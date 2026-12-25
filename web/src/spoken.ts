const SMALL = [
  'no',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** A whole number as the lake says it: "twenty-one", and figures from a hundred. */
export function numberWords(n: number): string {
  if (n >= 100) return String(n);
  if (n < SMALL.length) return SMALL[n]!;
  const [tens, ones] = [TENS[Math.floor(n / 10)]!, n % 10];
  return ones === 0 ? tens : `${tens}-${SMALL[ones]}`;
}

/** "one breath", "seven breaths". */
export function counted(n: number, one: string): string {
  return `${numberWords(n)} ${one}${n === 1 ? '' : 's'}`;
}

export function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const PRACTICE_WORDS: Record<string, string> = {
  breath: 'the breath',
  'body-scan': 'a body scan',
  'open-awareness': 'open awareness',
};

/** A practice as a sentence names it; your own as you typed it. */
export function practiceWords(practice: string): string {
  return PRACTICE_WORDS[practice] ?? practice;
}

export function lengthWords(minutes: number | null): string {
  return minutes === null ? 'as long as it takes' : counted(minutes, 'minute');
}
