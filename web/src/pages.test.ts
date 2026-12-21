// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { sitPage } from './sit';
import type { Listed, Opened } from './types';
import { wallPage } from './wall';

const MARKUP = '<img src=x onerror="alert(1)"> & <b>';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g stroke="#123456"></g></svg>';

function listed(practice: string): Listed {
  return {
    file: '2026-12-17_0640_zazen.pulse.json',
    summary: { startedAt: '2026-12-17T06:40:00+09:00', practice, durationSecs: 1200 },
    seal: {},
  } as unknown as Listed;
}

const PICTURE = { svg: SVG, scale: { from: 0, to: 600, left: 0, right: 1 } };
const LOOK = {
  theme: 'dark' as const,
  draw: () => SVG,
  measure: (text: string) => text.length * 0.01,
  closely: {
    draw: { inkScroll: () => PICTURE, braid: () => PICTURE, cloud: () => ({ svg: SVG, range: null }) },
    stretch: null,
    chose: () => {},
  },
};
const ACTIONS = { download: () => {}, downloadSession: () => {}, remove: async () => {} };

function opened(note: string | null): Opened {
  return {
    summary: { startedAt: '2026-12-17T06:40:00+09:00', practice: MARKUP, durationSecs: 1200 },
    rows: [{ label: 'movement', value: '<i>1 moment</i>', explanation: '' }],
    seal: {
      practice: 'zazen',
      startAngle: 0,
      caption: { minutes: 20, practice: 'zazen', startedAt: '', note },
      ringSecs: 600,
      marks: [],
      settling: null,
      movements: [],
    },
    legend: { radius: 0.494, start: 0, sweep: 6 },
    rings: [{ radius: 0.392, reach: 0.02, from: 0, to: 600 }],
    reading: {
      duration: 600,
      ringSecs: 600,
      heart: [],
      breath: [],
      breaths: [],
      beats: [],
      inStep: [],
      movements: [],
      settling: null,
    },
  } as unknown as Opened;
}

describe('text from sit files', () => {
  it('shows on the wall as text, never as markup', () => {
    const page = wallPage(
      { sits: [listed(MARKUP)], problems: [`<b>odd</b>.pulse.json: not a pulse session file`] },
      { theme: 'light', hemisphere: 'north', draw: () => SVG },
    );
    expect(page.querySelector('img, b')).toBeNull();
    expect(page.querySelector('.tile-about')?.textContent).toBe(`${MARKUP} · 20 min`);
    expect(page.querySelector('.problems li')?.textContent).toContain('<b>odd</b>');
  });

  it('shows on the sit page, its legend, and its details as text, never as markup', () => {
    const note = '<script>alert(1)</script> & rain';
    const page = sitPage(opened(note), LOOK, ACTIONS);
    expect(page.querySelector('script, img, b, i')).toBeNull();
    expect(page.querySelector('.note')?.textContent).toBe(note);
    expect(page.querySelector('.meta')?.textContent).toContain(MARKUP);
    expect(page.querySelector('.cover textPath')?.textContent).toBe(note);
    expect(page.querySelector('.cover text')?.getAttribute('fill')).toBe('#123456');
    expect(page.querySelector('.note + .seal-key summary')?.textContent).toBe('How to read this seal');
    expect(page.querySelector('.seal-key li:last-child')?.textContent).toContain(`${MARKUP}’s color`);
    expect(page.querySelector('table.rows')?.textContent).toContain('<i>1 moment</i>');
  });
});

describe('a sit without a note', () => {
  it('has no legend and no note line', () => {
    const page = sitPage(opened(null), LOOK, ACTIONS);
    expect(page.querySelector('.cover text')).toBeNull();
    expect(page.querySelector('.note')).toBeNull();
    expect(page.querySelector('.meta')).not.toBeNull();
  });
});

describe('deleting from the sit page', () => {
  const deleteButton = (page: HTMLElement) =>
    [...page.querySelectorAll('button')].find((node) => node.textContent === 'delete this sit…')!;

  it('sends one delete however fast the button is clicked', () => {
    // #given
    let removals = 0;
    const remove = () => {
      removals += 1;
      return new Promise<void>(() => {});
    };
    const button = deleteButton(sitPage(opened(null), LOOK, { ...ACTIONS, remove }));
    // #when
    button.click();
    button.click();
    // #then
    expect(removals).toBe(1);
  });

  it('can be clicked again once a delete has finished without leaving the page', async () => {
    // #given
    let removals = 0;
    const remove = async () => {
      removals += 1;
    };
    const button = deleteButton(sitPage(opened(null), LOOK, { ...ACTIONS, remove }));
    // #when
    button.click();
    await new Promise((settled) => setTimeout(settled, 0));
    button.click();
    // #then
    expect(removals).toBe(2);
  });
});
