// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { beginPage } from './begin';
import type { BluetoothState } from './bluetooth';
import { DEFAULT_CHOICES, type SitChoices } from './choices';

const LAST: SitChoices = { practice: 'zazen', minutes: 20, scene: 'corona', bell: 'bowl', practices: [] };

function page(
  choices: SitChoices,
  state: BluetoothState = 'ready',
  problem: string | null = null,
  settled: () => Promise<void> = async () => {},
) {
  const started: [string, SitChoices][] = [];
  const way = (name: string) => (made: SitChoices) => {
    started.push([name, made]);
    return settled();
  };
  const element = beginPage(choices, state, { connect: way('connect'), simulate: way('simulate') }, problem);
  document.body.replaceChildren(element);
  const button = (text: string) => {
    const found = [...element.querySelectorAll('button')].find((b) => b.textContent === text);
    if (!found) throw new Error(`no button ${text}`);
    return found;
  };
  const select = (label: string) => element.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
  const choose = (label: string, words: string) => {
    const option = [...select(label).options].find((o) => o.textContent === words);
    if (!option) throw new Error(`no ${words} in ${label}`);
    select(label).value = option.value;
    select(label).dispatchEvent(new Event('change', { bubbles: true }));
  };
  const field = (label: string) => element.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const type = (label: string, value: string) => {
    field(label).value = value;
    field(label).dispatchEvent(new Event('input', { bubbles: true }));
  };
  const enter = (label: string, key = 'Enter') =>
    field(label).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  /** The sentence as it reads on the page. */
  const sentence = () => {
    const copy = element.querySelector('.sentence')!.cloneNode(true) as HTMLElement;
    for (const hidden of copy.querySelectorAll('select, [hidden]')) hidden.remove();
    return copy.textContent!.replace(/\s+/g, ' ').trim();
  };
  const text = (selector: string) => element.querySelector(selector)?.textContent;
  return { element, started, button, click: (words: string) => button(words).click(), select, choose, field, type, enter, sentence, text };
}

describe('the sentence that begins a sit', () => {
  it('starts from your last sit', () => {
    // #given
    const last: SitChoices = { ...LAST, minutes: 25, practice: 'walking', practices: ['walking'], scene: 'darkroom', bell: 'none' };
    // #then
    expect(page(LAST).sentence()).toBe('Sit with zazen for twenty minutes, in moonlight, with a bowl at each end.');
    expect(page(last).sentence()).toBe('Sit with walking for twenty-five minutes, in the dark, with silence at each end.');
  });

  it('starts from the breath, as long as it takes, the very first time', () => {
    // #then
    expect(page(DEFAULT_CHOICES).sentence()).toBe(
      'Sit with the breath for as long as it takes, in moonlight, with a bowl at each end.',
    );
  });

  it('follows what is chosen, and stores the scene and the bell by their own names', () => {
    // #given
    const { choose, sentence, click, started } = page(LAST);
    // #when
    choose('Practice', 'a body scan');
    choose('Length', 'forty-five minutes');
    choose('Scene', 'the dark');
    choose('Bell', 'silence');
    click('Connect the strap');
    // #then
    expect(sentence()).toBe('Sit with a body scan for forty-five minutes, in the dark, with silence at each end.');
    expect(started).toEqual([
      ['connect', { practice: 'body-scan', minutes: 45, scene: 'darkroom', bell: 'none', practices: [] }],
    ]);
  });

  it('offers your own practices after the five', () => {
    // #given
    const { select } = page({ ...LAST, practices: ['walking'] });
    // #then
    expect([...select('Practice').options].map((option) => option.textContent)).toEqual([
      'the breath',
      'zazen',
      'metta',
      'a body scan',
      'open awareness',
      'walking',
      'something else…',
    ]);
  });

  it('takes a practice of your own, typed into the sentence, and keeps it with a real sit', () => {
    // #given
    const { choose, type, enter, sentence, click, started, field } = page(LAST);
    // #when
    choose('Practice', 'something else…');
    const focused = document.activeElement === field('Your practice');
    type('Your practice', ' tea ');
    enter('Your practice');
    click('Connect the strap');
    // #then
    expect(focused).toBe(true);
    expect(sentence()).toBe('Sit with tea for twenty minutes, in moonlight, with a bowl at each end.');
    expect(started[0]?.[1]).toEqual({ ...LAST, practice: 'tea', practices: ['tea'] });
  });

  it('uses what is typed even when the strap is connected straight away', () => {
    // #given
    const { choose, type, click, started } = page(LAST);
    choose('Practice', 'something else…');
    // #when
    type('Your practice', 'tea');
    click('Connect the strap');
    // #then
    expect(started[0]?.[1].practice).toBe('tea');
  });

  it('doesn’t keep a practice from a simulated sit', () => {
    // #given
    const { choose, type, enter, click, started } = page(LAST);
    choose('Practice', 'something else…');
    type('Your practice', 'tea');
    enter('Your practice');
    // #when
    click('Use a simulated strap');
    // #then
    expect(started).toEqual([['simulate', { ...LAST, practice: 'tea', practices: [] }]]);
  });

  it('goes back to what was chosen when the field is left empty', () => {
    // #given
    const { choose, type, enter, field, sentence } = page(LAST);
    choose('Practice', 'something else…');
    // #when
    type('Your practice', 'te');
    type('Your practice', '  ');
    field('Your practice').dispatchEvent(new FocusEvent('blur'));
    choose('Length', 'another length…');
    type('Minutes', '40');
    enter('Minutes', 'Escape');
    // #then
    expect(sentence()).toBe('Sit with zazen for twenty minutes, in moonlight, with a bowl at each end.');
  });

  it('takes a length from 1 to 600 minutes, and ignores the rest', () => {
    // #given
    const { choose, type, enter, sentence, click, started } = page(LAST);
    // #when
    choose('Length', 'another length…');
    type('Minutes', '25');
    type('Minutes', '2500');
    enter('Minutes');
    click('Connect the strap');
    // #then
    expect(sentence()).toContain('for twenty-five minutes,');
    expect(started[0]?.[1].minutes).toBe(25);
  });

  it('shows a practice named with markup as the text it is', () => {
    // #given
    const { element, sentence } = page({ ...LAST, practice: '<b>x</b>', practices: ['<b>x</b>'] });
    // #then
    expect(sentence()).toContain('Sit with <b>x</b> for');
    expect(element.querySelector('b')).toBeNull();
  });
});

describe('the ways into a sit', () => {
  it('are the strap, a simulated one, or not now', () => {
    // #given
    const strap = page(LAST);
    const simulated = page(LAST);
    // #when
    strap.click('Connect the strap');
    simulated.click('Use a simulated strap');
    // #then
    expect([strap.started, simulated.started]).toEqual([[['connect', LAST]], [['simulate', LAST]]]);
    expect([...strap.element.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Not now', '#/']]);
    expect(strap.element.textContent).toContain('Wet the strap’s electrodes and put it on first');
  });

  it('say the strap is connecting, and start nothing more until it is connected or not', async () => {
    // #given
    let done = () => {};
    const connecting = new Promise<void>((resolve) => {
      done = resolve;
    });
    const { click, button, started, text } = page(LAST, 'ready', null, () => connecting);
    const ways = () => ['Connect the strap', 'Use a simulated strap'].map((way) => button(way).disabled);
    // #when
    click('Connect the strap');
    click('Connect the strap');
    click('Use a simulated strap');
    const waiting = [text('[role="status"]'), ways()];
    done();
    await connecting;
    await Promise.resolve();
    // #then
    expect(started).toEqual([['connect', LAST]]);
    expect(waiting).toEqual(['Connecting to the strap…', [true, true]]);
    expect([text('[role="status"]'), ways()]).toEqual(['', [false, false]]);
  });

  it('are only the simulated strap where there is no Web Bluetooth, and say why', () => {
    // #given
    const { element, text } = page(LAST, 'missing');
    // #then
    expect(text('.begin-note')).toBe(
      'Recording needs Chrome or Edge on a computer or Android, and a Polar H10. Everything else works here, and so does a simulated sit.',
    );
    expect([...element.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Use a simulated strap']);
  });

  it('say when Bluetooth is off or missing on this device', () => {
    // #given
    const { element, text } = page(LAST, 'off');
    // #then
    expect(text('.begin-note')).toBe('Bluetooth is off or missing on this device.');
    expect([...element.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Use a simulated strap']);
  });

  it('say how to turn Bluetooth on where Brave keeps it from websites', () => {
    // #given
    const { element, text } = page(LAST, 'kept');
    // #then
    expect(text('.begin-note')).toBe(
      'Brave turns Bluetooth off for websites. To use the strap here, set brave://flags/#brave-web-bluetooth-api to Enabled and relaunch, or open this page in Chrome or Edge.',
    );
    expect(text('.begin-note code')).toBe('brave://flags/#brave-web-bluetooth-api');
    expect([...element.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Use a simulated strap']);
  });

  it('say why the strap didn’t connect, and offer to try again', () => {
    // #given
    const problem = 'That device doesn’t send heart rate.';
    const { click, started, text } = page(LAST, 'ready', problem);
    // #when
    click('Try again');
    // #then
    expect([text('[role="alert"]'), started]).toEqual([problem, [['connect', LAST]]]);
  });
});
