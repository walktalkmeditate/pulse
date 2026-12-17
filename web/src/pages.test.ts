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

const LOOK = { theme: 'dark' as const, draw: () => SVG, measure: (text: string) => text.length * 0.01 };
const ACTIONS = { download: () => {}, downloadSession: () => {}, remove: () => {} };

function opened(note: string | null): Opened {
  return {
    summary: { startedAt: '2026-12-17T06:40:00+09:00', practice: MARKUP, durationSecs: 1200 },
    rows: [{ label: 'movement', value: '<i>1 moment</i>', explanation: '' }],
    seal: { practice: 'zazen', startAngle: 0, caption: { minutes: 20, practice: 'zazen', startedAt: '', note } },
    legend: { radius: 0.494, start: 0, sweep: 6 },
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
