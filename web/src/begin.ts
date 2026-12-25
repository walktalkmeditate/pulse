import type { BluetoothState } from './bluetooth';
import { BELLS, LENGTHS, minutesOf, PRACTICES, SCENES, type SitChoices } from './choices';
import { el, prose } from './dom';
import { lengthWords, practiceWords } from './spoken';

const HINT =
  'Wet the strap’s electrodes and put it on first; it wakes on skin contact. Close Polar Beat or a watch that may be holding it.';
const WHY_NOT: Record<Exclude<BluetoothState, 'ready'>, string> = {
  missing:
    'Recording needs Chrome or Edge on a computer or Android, and a Polar H10. Everything else works here, and so does a simulated sit.',
  off: 'Bluetooth is off or missing on this device.',
  kept: 'Brave turns Bluetooth off for websites. To use the strap here, set `brave://flags/#brave-web-bluetooth-api` to Enabled and relaunch, or open this page in Chrome or Edge.',
};
const CONNECTING = 'Connecting to the strap…';
const SCENE_WORDS = { corona: 'moonlight', darkroom: 'the dark' };
const BELL_WORDS = { bowl: 'a bowl', none: 'silence' };

/** The ways into a sit; each settles once its strap's sit is over, or once there is no strap. */
export interface BeginActions {
  connect(choices: SitChoices): Promise<void>;
  simulate(choices: SitChoices): Promise<void>;
}

/** Begin a sit: one sentence, starting from your last sit, with every choice a blank in it. */
export function beginPage(
  initial: SitChoices,
  state: BluetoothState,
  actions: BeginActions,
  problem: string | null = null,
): HTMLElement {
  const choices: SitChoices = { ...initial, practices: [...initial.practices] };
  const practice = blank({
    label: 'Practice',
    known: [...new Set([...PRACTICES, ...choices.practices, choices.practice])],
    chosen: choices.practice,
    words: practiceWords,
    choose: (chosen) => (choices.practice = chosen),
    own: {
      offer: 'something else…',
      field: el('input', { type: 'text', 'aria-label': 'Your practice', maxlength: '60', autocomplete: 'off' }),
      read: (typed) => typed.trim() || null,
    },
  });
  const length = blank({
    label: 'Length',
    known: [...new Set([...LENGTHS, choices.minutes])],
    chosen: choices.minutes,
    words: lengthWords,
    choose: (chosen) => (choices.minutes = chosen),
    own: {
      offer: 'another length…',
      field: el('input', { type: 'number', 'aria-label': 'Minutes', min: '1', max: '600', inputmode: 'numeric' }),
      unit: ' minutes',
      read: minutesOf,
    },
  });
  const scene = blank({
    label: 'Scene',
    known: SCENES,
    chosen: choices.scene,
    words: (name) => SCENE_WORDS[name],
    choose: (chosen) => (choices.scene = chosen),
  });
  const bell = blank({
    label: 'Bell',
    known: BELLS,
    chosen: choices.bell,
    words: (mode) => BELL_WORDS[mode],
    choose: (chosen) => (choices.bell = chosen),
  });

  const status = el('p', { class: 'begin-status', role: 'status' });
  const starts: HTMLButtonElement[] = [];
  let starting = false;
  const start = (go: () => Promise<void>, waiting: string) => {
    if (starting) return;
    starting = true;
    status.textContent = waiting;
    for (const way of starts) way.disabled = true;
    const done = () => {
      starting = false;
      status.textContent = '';
      for (const way of starts) way.disabled = false;
    };
    go().then(done, done);
  };

  const simulate = button('Use a simulated strap', 'plain', () => start(() => actions.simulate({ ...choices }), ''));
  starts.push(simulate);
  if (state === 'ready') {
    const connect = button(problem === null ? 'Connect the strap' : 'Try again', 'go', () =>
      start(() => actions.connect(withOwnPractice(choices)), CONNECTING),
    );
    starts.unshift(connect);
  }
  return el(
    'section',
    { class: 'begin-sit' },
    el('h1', { class: 'unseen' }, 'Begin a sit'),
    el('p', { class: 'sentence' }, 'Sit with ', practice, ' for ', clause(length), ' in ', clause(scene), ' with ', bell, ' at each end.'),
    problem !== null && el('p', { class: 'begin-note', role: 'alert' }, problem),
    state !== 'ready' && el('p', { class: 'begin-note' }, ...prose(WHY_NOT[state])),
    el('p', { class: 'ways' }, ...starts, el('a', { class: 'plain', href: '#/' }, 'Not now')),
    status,
    state === 'ready' && el('p', { class: 'small' }, HINT),
  );
}

/** A blank and the comma after it, which never starts a line alone. */
function clause(blank: HTMLElement): HTMLElement {
  return el('span', { class: 'clause' }, blank, ',');
}

interface Blank<T> {
  label: string;
  known: readonly T[];
  chosen: T;
  words(value: T): string;
  choose(value: T): void;
  /** A last option that opens a field for something not offered. */
  own?: { offer: string; field: HTMLInputElement; unit?: string; read(typed: string): T | null };
}

/**
 * One blank of the sentence: the chosen words, under a see-through `<select>`
 * that brings the device's own picker, so the words can wrap as text does.
 */
function blank<T>({ label, known, chosen, words, choose, own }: Blank<T>): HTMLElement {
  const values = [...known];
  const shown = el('span', { 'aria-hidden': 'true' });
  const select = el('select', { 'aria-label': label });
  const picked = el('span', { class: 'blank' }, shown, select);
  const field = own && el('span', { class: 'typed', hidden: '' }, own.field, own.unit);
  let kept = chosen;

  const fill = () => {
    const options = values.map((value, i) => el('option', { value: String(i) }, words(value)));
    if (own) options.push(el('option', { value: 'own' }, own.offer));
    select.replaceChildren(...options);
  };
  const settle = (value: T) => {
    if (!values.includes(value)) {
      values.push(value);
      fill();
    }
    kept = value;
    select.value = String(values.indexOf(value));
    shown.textContent = words(value);
    choose(value);
  };
  fill();
  settle(chosen);

  select.addEventListener('change', () => {
    if (select.value !== 'own') {
      settle(values[Number(select.value)]!);
      return;
    }
    own!.field.value = '';
    picked.hidden = true;
    field!.hidden = false;
    own!.field.focus();
  });
  if (!own || !field) return el('span', {}, picked);

  let typed: T | null = null;
  const close = (value: T) => {
    typed = null;
    field.hidden = true;
    picked.hidden = false;
    settle(value);
  };
  own.field.addEventListener('input', () => {
    typed = own.field.value.trim() === '' ? null : (own.read(own.field.value) ?? typed);
    choose(typed ?? kept);
  });
  own.field.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close(event.key === 'Enter' ? (typed ?? kept) : kept);
    select.focus();
  });
  own.field.addEventListener('blur', (event) => {
    const pressing = event.relatedTarget instanceof HTMLButtonElement;
    if (!field.hidden && !pressing) close(typed ?? kept);
  });
  return el('span', {}, picked, field);
}

/** The choices, with a practice of your own kept among your practices. */
function withOwnPractice(choices: SitChoices): SitChoices {
  const own = !PRACTICES.includes(choices.practice) && !choices.practices.includes(choices.practice);
  return { ...choices, practices: own ? [...choices.practices, choices.practice] : [...choices.practices] };
}

function button(label: string, className: string, run: () => void): HTMLButtonElement {
  const node = el('button', { class: className, type: 'button' }, label);
  node.addEventListener('click', run);
  return node;
}
