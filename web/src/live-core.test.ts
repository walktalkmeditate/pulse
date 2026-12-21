import { beforeAll, describe, expect, it } from 'vitest';
import { journalLines, PLAYED_SETUP, playSimulatedSit } from './played-sit';
import { loadRealCore } from './real-core';
import { assembleJournal, liveSit, readJournal } from './wasm';

beforeAll(loadRealCore);

describe('the typed core', () => {
  it('plays a simulated sit whose journal assembles into the sit it was', () => {
    // #given
    const actions = playSimulatedSit();
    const ended = actions.find((action) => action.kind === 'ended');
    // #when
    const session = JSON.parse(
      assembleJournal(journalLines(actions).join('\n'), ended?.kind === 'ended' ? ended.endedAt : '', 'rain'),
    );
    // #then
    expect([session.practice, session.note, session.recordedBy, session.device.id]).toEqual([
      'zazen',
      'rain',
      'pulse 0.1.0 (web)',
      'A1B2C3D4',
    ]);
    expect(actions.flatMap((action) => (action.kind === 'bell' ? [action.strike] : []))).toEqual(['opening', 'closing']);
  });

  it('says whose sit a journal holds and how far it got', () => {
    // #given
    const journal = journalLines(playSimulatedSit()).join('\n');
    // #when
    const read = readJournal(journal);
    // #then
    expect([read.id, read.practice, read.startedAt.slice(0, 13), read.lastAt > 50]).toEqual([
      'played-sit',
      'zazen',
      '2026-12-17T06',
      true,
    ]);
  });

  it('draws a waiting corona as one faint circle of strokes', () => {
    // #given
    const sit = liveSit(PLAYED_SETUP);
    // #when
    const strokes = sit.frame(0, false);
    // #then
    expect(strokes).toHaveLength(1);
    expect([strokes[0]?.d.startsWith('M'), strokes[0]?.fill]).toEqual([true, null]);
    expect(sit.phase()).toEqual({ phase: 'listening', contactHint: false });
    sit.release();
  });
});
