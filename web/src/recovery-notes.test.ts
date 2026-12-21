// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { recoveredText, recoveryNotes } from './recovery-notes';
import type { Unfinished } from './recovery';

const SUMMARY = { id: 'cut-short', startedAt: '2026-12-17T06:40:00+09:00', practice: 'zazen', lastAt: 412 };
const FOUND: Unfinished = { id: 'cut-short', text: '…', summary: SUMMARY };
const BROKEN: Unfinished = { id: 'broken', problem: 'the journal is empty' };

describe('notes about unfinished sits', () => {
  it('say nothing when there are none', () => {
    // #given
    const none: Unfinished[] = [];
    // #when
    const notes = recoveryNotes(none, { recover: () => {}, discard: () => {} });
    // #then
    expect(notes).toBeNull();
  });

  it('name each sit cut short, with Recover it and Discard', () => {
    // #given
    const done: string[] = [];
    const notes = recoveryNotes([FOUND, BROKEN], {
      recover: (found) => void done.push(`recover ${found.id}`),
      discard: (id) => void done.push(`discard ${id}`),
    });
    // #when
    for (const button of notes?.querySelectorAll('button') ?? []) button.click();
    // #then
    expect([...(notes?.querySelectorAll('p') ?? [])].map((p) => p.textContent)).toEqual([
      'An unfinished zazen sit from Thursday 17 December, 6:40 am. Recover it · Discard',
      'An unfinished sit couldn’t be read (the journal is empty). Discard',
    ]);
    expect(done).toEqual(['recover cut-short', 'discard cut-short', 'discard broken']);
  });

  it('say which sit came back', () => {
    // #given
    const summary = SUMMARY;
    // #when
    const said = recoveredText(summary);
    // #then
    expect(said).toBe('Recovered the zazen sit from 6:40 am.');
  });
});
