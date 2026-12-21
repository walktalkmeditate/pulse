import type { BluetoothState } from './bluetooth';
import { BELLS, LENGTHS, lengthText, minutesOf, PRACTICES, SCENES, type SitChoices } from './choices';
import { el } from './dom';
import { BEGIN_HREF } from './routes';

const OTHER = 'other…';
const HINT =
  'Wet the strap’s electrodes and put it on first; it wakes on skin contact. Close Polar Beat or a watch that may be holding it.';
const NO_BLUETOOTH =
  'Recording needs Chrome or Edge on a computer or Android, and a Polar H10. Everything else works here, and so does a simulated sit.';
const BLUETOOTH_OFF = 'Bluetooth is off or missing on this device.';
const CONNECTING = 'Connecting to the strap…';

/** The ways into a sit; each settles once its strap's sit is over, or once there is no strap. */
export interface BeginActions {
  connect(choices: SitChoices): Promise<void>;
  simulate(choices: SitChoices): Promise<void>;
}

/**
 * Begin a sit: your last sit as one line, with every choice a "change" away
 * (open from the start the very first time), then the strap or a simulated one.
 */
export function beginPage(
  initial: SitChoices,
  first: boolean,
  state: BluetoothState,
  actions: BeginActions,
  problem: string | null = null,
): HTMLElement {
  const choices: SitChoices = { ...initial, practices: [...initial.practices] };
  const line = el('p', { class: 'begin-line' });
  const more = el('p', { class: 'begin-more' });
  const change = button('change', 'link', () => {
    rows.hidden = false;
  });
  const marks: (() => void)[] = [];
  const redraw = () => {
    line.textContent = `${choices.practice} · ${lengthText(choices.minutes)}`;
    more.replaceChildren(`${choices.scene} · ${choices.bell} · `, change);
    for (const mark of marks) mark();
  };

  const practices = [...PRACTICES, ...choices.practices.filter((practice) => !PRACTICES.includes(practice))];
  const named = el('input', { type: 'text', name: 'practice', 'aria-label': 'your practice', hidden: '' });
  named.addEventListener('input', () => {
    const typed = named.value.trim();
    if (typed) choices.practice = typed;
    redraw();
  });
  const typedMinutes = el('input', { type: 'number', name: 'minutes', min: '1', max: '600', 'aria-label': 'minutes', hidden: '' });
  typedMinutes.addEventListener('input', () => {
    const minutes = minutesOf(typedMinutes.value);
    if (minutes !== null) choices.minutes = minutes;
    redraw();
  });

  const rows = el(
    'div',
    { class: 'begin-rows' },
    row('practice', 'practice', [
      ...practices.map((practice) =>
        chip(practice.replaceAll('-', ' '), () => choices.practice === practice, () => {
          choices.practice = practice;
          named.hidden = true;
        }),
      ),
      chip(OTHER, () => !practices.includes(choices.practice), () => {
        named.hidden = false;
        named.focus();
      }),
      named,
    ]),
    row('minutes', 'length', [
      ...LENGTHS.map((minutes) =>
        chip(minutes === null ? 'open' : String(minutes), () => choices.minutes === minutes, () => {
          choices.minutes = minutes;
          typedMinutes.hidden = true;
        }),
      ),
      chip(OTHER, () => !LENGTHS.includes(choices.minutes), () => {
        typedMinutes.hidden = false;
        typedMinutes.focus();
      }),
      typedMinutes,
    ]),
    row(
      'scene',
      'scene',
      SCENES.map((scene) => chip(scene, () => choices.scene === scene, () => (choices.scene = scene))),
    ),
    row(
      'bell',
      'bell',
      BELLS.map((bell) => chip(bell, () => choices.bell === bell, () => (choices.bell = bell))),
    ),
  );
  rows.hidden = !first;

  function chip(label: string, chosen: () => boolean, choose: () => void): HTMLButtonElement {
    const node = button(label, 'chip', () => {
      choose();
      redraw();
    });
    marks.push(() => node.setAttribute('aria-pressed', String(chosen())));
    return node;
  }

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

  const ways: Node[] = [];
  if (problem !== null) ways.push(el('p', { class: 'begin-problem' }, problem));
  if (state === 'ready') {
    const connect = button(problem === null ? 'Connect the strap' : 'Try again', 'begin', () =>
      start(() => actions.connect(withOwnPractice(choices)), CONNECTING),
    );
    starts.push(connect);
    ways.push(el('p', { class: 'actions' }, connect), status);
  } else {
    ways.push(el('p', { class: 'begin-note' }, state === 'missing' ? NO_BLUETOOTH : BLUETOOTH_OFF));
  }
  const simulate = button('or try it with a simulated strap', 'link', () => start(() => actions.simulate({ ...choices }), ''));
  starts.push(simulate);
  ways.push(el('p', {}, simulate));
  if (state === 'ready') ways.push(el('p', { class: 'small' }, HINT));

  redraw();
  return el('section', { class: 'begin-sit' }, el('h1', {}, 'Begin a sit'), line, more, rows, ...ways);
}

/** The choices, with a practice of your own kept among your practices. */
function withOwnPractice(choices: SitChoices): SitChoices {
  const own = !PRACTICES.includes(choices.practice) && !choices.practices.includes(choices.practice);
  return { ...choices, practices: own ? [...choices.practices, choices.practice] : [...choices.practices] };
}

function row(name: string, label: string, children: Node[]): HTMLElement {
  return el('div', { class: 'begin-row', 'data-row': name }, el('span', { class: 'label' }, label), ...children);
}

function button(label: string, className: string, run: () => void): HTMLButtonElement {
  const node = el('button', { class: className, type: 'button' }, label);
  node.addEventListener('click', run);
  return node;
}

/** "Begin a sit", the way from the home page and the first visit. */
export function beginLink(): HTMLAnchorElement {
  return el('a', { class: 'begin', href: BEGIN_HREF }, 'Begin a sit');
}
