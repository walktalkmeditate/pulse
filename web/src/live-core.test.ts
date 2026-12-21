import { beforeAll, describe, expect, it } from 'vitest';
import { loadRealCore } from './real-core';
import type { SitAction, SitSetup } from './types';
import { assembleJournal, liveSit, readJournal, simulator } from './wasm';

const SETUP: SitSetup = {
  id: 'typed-sit',
  practice: 'zazen',
  minutes: 1,
  scene: 'corona',
  hasPmd: true,
  recordedBy: 'pulse 0.1.0 (web)',
  deviceName: 'Polar H10 A1B2C3D4',
  firmware: '3.1.1',
};

function wall(now: number): string {
  const secs = Math.floor(now);
  return `2026-12-17T06:${String(40 + Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}+09:00`;
}

/** A one-minute simulated sit through the typed core: everything it asked for. */
function playedSit(): SitAction[] {
  const sit = liveSit(SETUP);
  const strap = simulator(7);
  const actions: SitAction[] = [];
  for (let now = 0; now < 200 && sit.phase().phase !== 'done'; now += 0.05) {
    const inputs: [Parameters<typeof sit.handle>[2], Uint8Array][] = strap
      .advance(now)
      .map((packet) => [packet.kind, new Uint8Array(packet.bytes)]);
    if (sit.phase().phase === 'arrival') inputs.push(['enter', new Uint8Array()]);
    inputs.push(['tick', new Uint8Array()]);
    for (let next = inputs.shift(); next; next = inputs.shift()) {
      for (const action of sit.handle(now, wall(now), next[0], next[1])) {
        if (action.kind === 'send') inputs.push(['pmdControl', strap.answer(new Uint8Array(action.bytes))]);
        actions.push(action);
      }
    }
  }
  sit.release();
  return actions;
}

beforeAll(loadRealCore);

describe('the typed core', () => {
  it('plays a simulated sit whose journal assembles into the sit it was', () => {
    // #given
    const actions = playedSit();
    const journal = actions.flatMap((action) => (action.kind === 'journal' ? [action.line] : [])).join('\n');
    const ended = actions.find((action) => action.kind === 'ended');
    // #when
    const session = JSON.parse(assembleJournal(journal, ended?.kind === 'ended' ? ended.endedAt : '', 'rain'));
    // #then
    expect([session.practice, session.note, session.recordedBy, session.device.id]).toEqual([
      'zazen',
      'rain',
      'pulse 0.1.0 (web)',
      'A1B2C3D4',
    ]);
    expect(actions.filter((action) => action.kind === 'bell').map((action) => action.kind === 'bell' && action.strike)).toEqual([
      'opening',
      'closing',
    ]);
  });

  it('says whose sit a journal holds and how far it got', () => {
    // #given
    const journal = playedSit()
      .flatMap((action) => (action.kind === 'journal' ? [action.line] : []))
      .join('\n');
    // #when
    const read = readJournal(journal);
    // #then
    expect([read.id, read.practice, read.startedAt.slice(0, 13), read.lastAt > 50]).toEqual([
      'typed-sit',
      'zazen',
      '2026-12-17T06',
      true,
    ]);
  });

  it('draws a waiting corona as one faint circle of strokes', () => {
    // #given
    const sit = liveSit(SETUP);
    // #when
    const strokes = sit.frame(0, false);
    // #then
    expect(strokes).toHaveLength(1);
    expect([strokes[0]?.d.startsWith('M'), strokes[0]?.fill]).toEqual([true, null]);
    expect(sit.phase()).toEqual({ phase: 'listening', contactHint: false });
    sit.release();
  });
});
