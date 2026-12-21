// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { beginLink, beginPage } from './begin';
import { DEFAULT_CHOICES, type SitChoices } from './choices';

const LAST: SitChoices = { practice: 'zazen', minutes: 20, scene: 'corona', bell: 'bowl', practices: [] };

function page(
  choices: SitChoices,
  first = false,
  state: 'ready' | 'missing' | 'off' = 'ready',
  problem: string | null = null,
  settled: () => Promise<void> = async () => {},
) {
  const started: [string, SitChoices][] = [];
  const element = beginPage(
    choices,
    first,
    state,
    {
      connect: (made) => {
        started.push(['connect', made]);
        return settled();
      },
      simulate: (made) => {
        started.push(['simulate', made]);
        return settled();
      },
    },
    problem,
  );
  const click = (text: string) => {
    const button = [...element.querySelectorAll('button')].find((b) => b.textContent === text);
    if (!button) throw new Error(`no button ${text}`);
    button.click();
  };
  const clickIn = (row: string, text: string) => {
    const button = [...element.querySelectorAll(`.begin-row[data-row="${row}"] button`)].find((b) => b.textContent === text);
    if (!(button instanceof HTMLButtonElement)) throw new Error(`no ${text} in ${row}`);
    button.click();
  };
  const text = (selector: string) => element.querySelector(selector)?.textContent;
  return { element, started, click, clickIn, text };
}

describe('Begin a sit', () => {
  it('shows your last sit as one line, with its scene and bell', () => {
    // #given
    const { element, text } = page(LAST);
    // #when
    const rows = element.querySelector<HTMLElement>('.begin-rows');
    // #then
    expect([text('.begin-line'), text('.begin-more'), rows?.hidden]).toEqual(['zazen · 20 min', 'corona · bowl · change', true]);
  });

  it('opens every choice the very first time', () => {
    // #given
    const { element, text } = page(DEFAULT_CHOICES, true);
    // #when
    const rows = element.querySelector<HTMLElement>('.begin-rows');
    // #then
    expect([text('.begin-line'), rows?.hidden]).toEqual(['breath · open-ended', false]);
  });

  it('opens the choices on change, and the line follows what is chosen', () => {
    // #given
    const { click, text, element } = page(LAST);
    // #when
    click('change');
    for (const choice of ['metta', '30', 'darkroom', 'none']) click(choice);
    // #then
    expect([text('.begin-line'), text('.begin-more'), element.querySelector<HTMLElement>('.begin-rows')?.hidden]).toEqual([
      'metta · 30 min',
      'darkroom · none · change',
      false,
    ]);
  });

  it('connects the strap with the choices made, or tries a simulated one with them', () => {
    // #given
    const strap = page(LAST);
    const simulated = page(LAST);
    // #when
    strap.click('Connect the strap');
    simulated.click('or try it with a simulated strap');
    // #then
    expect([strap.started, simulated.started]).toEqual([[['connect', LAST]], [['simulate', LAST]]]);
  });

  it('says it is connecting, and starts nothing more until the strap is connected or not', async () => {
    // #given
    let done = () => {};
    const connecting = new Promise<void>((resolve) => {
      done = resolve;
    });
    const { element, click, started, text } = page(LAST, false, 'ready', null, () => connecting);
    const ways = () =>
      [...element.querySelectorAll('button')].filter((way) =>
        ['Connect the strap', 'or try it with a simulated strap'].includes(way.textContent ?? ''),
      );
    // #when
    click('Connect the strap');
    click('Connect the strap');
    click('or try it with a simulated strap');
    const waiting = [text('.begin-status'), ways().map((way) => way.disabled)];
    done();
    await connecting;
    await Promise.resolve();
    // #then
    expect(started).toEqual([['connect', LAST]]);
    expect(waiting).toEqual(['Connecting to the strap…', [true, true]]);
    expect([text('.begin-status'), ways().map((way) => way.disabled)]).toEqual(['', [false, false]]);
  });

  it('takes a practice of your own, and keeps it among your practices', () => {
    // #given
    const { click, clickIn, element, started, text } = page(LAST);
    click('change');
    clickIn('practice', 'other…');
    const named = element.querySelector<HTMLInputElement>('input[name="practice"]');
    // #when
    if (named) {
      named.value = 'walking';
      named.dispatchEvent(new Event('input'));
    }
    click('Connect the strap');
    // #then
    expect(text('.begin-line')).toBe('walking · 20 min');
    expect(started[0]?.[1]).toEqual({ ...LAST, practice: 'walking', practices: ['walking'] });
  });

  it('offers your own practices beside the five', () => {
    // #given
    const { element } = page({ ...LAST, practice: 'walking', practices: ['walking'] }, false);
    // #when
    const practices = [...element.querySelectorAll('.begin-row[data-row="practice"] button')].map((b) => b.textContent);
    // #then
    expect(practices).toEqual(['breath', 'zazen', 'metta', 'body scan', 'open awareness', 'walking', 'other…']);
  });

  it('takes a length of your own, in minutes', () => {
    // #given
    const { click, clickIn, element, text } = page(LAST);
    click('change');
    clickIn('minutes', 'other…');
    const minutes = [...element.querySelectorAll<HTMLInputElement>('input[name="minutes"]')][0];
    // #when
    if (minutes) {
      minutes.value = '25';
      minutes.dispatchEvent(new Event('input'));
    }
    // #then
    expect(text('.begin-line')).toBe('zazen · 25 min');
  });

  it('says recording needs Chrome or Edge where there is no Web Bluetooth, and keeps the simulated strap', () => {
    // #given
    const { element, text } = page(LAST, false, 'missing');
    // #when
    const buttons = [...element.querySelectorAll('button')].map((b) => b.textContent);
    // #then
    expect(text('.begin-note')).toBe(
      'Recording needs Chrome or Edge on a computer or Android, and a Polar H10. Everything else works here, and so does a simulated sit.',
    );
    expect(buttons).not.toContain('Connect the strap');
    expect(buttons).toContain('or try it with a simulated strap');
  });

  it('says when Bluetooth is off or missing on this device', () => {
    // #given
    const { element, text } = page(LAST, false, 'off');
    // #when
    const buttons = [...element.querySelectorAll('button')].map((b) => b.textContent);
    // #then
    expect(text('.begin-note')).toBe('Bluetooth is off or missing on this device.');
    expect(buttons).not.toContain('Connect the strap');
  });

  it('says why the strap didn’t connect, and offers to try again', () => {
    // #given
    const problem = 'That device doesn’t send heart rate.';
    const { click, started, text } = page(LAST, false, 'ready', problem);
    // #when
    click('Try again');
    // #then
    expect([text('.begin-problem'), started]).toEqual([problem, [['connect', LAST]]]);
  });
});

describe('the way to Begin a sit', () => {
  it('is a link to the begin page', () => {
    // #given
    const link = beginLink();
    // #when
    const shown = [link.tagName, link.getAttribute('href'), link.textContent];
    // #then
    expect(shown).toEqual(['A', '#/begin', 'Begin a sit']);
  });
});
