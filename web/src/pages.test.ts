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

function opened(note: string | null): Opened {
  return {
    summary: { startedAt: '2026-12-17T06:40:00+09:00', practice: MARKUP, durationSecs: 1200 },
    rows: [],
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

  it('shows on the sit page as text, never as markup', () => {
    const page = sitPage(opened(`<script>alert(1)</script> & rain`), { theme: 'dark', draw: () => SVG });
    expect(page.querySelector('script, img, b')).toBeNull();
    expect(page.querySelector('.note')?.textContent).toBe('<script>alert(1)</script> & rain');
    expect(page.querySelector('.meta')?.textContent).toContain(MARKUP);
  });
});
