import type { SitAction, SitSetup } from './types';
import { liveSit, simulator } from './wasm';

export const PLAYED_SETUP: SitSetup = {
  id: 'played-sit',
  practice: 'zazen',
  minutes: 1,
  scene: 'corona',
  hasPmd: true,
  recordedBy: 'pulse 0.1.0 (web)',
  deviceName: 'Polar H10 A1B2C3D4',
  firmware: '3.1.1',
};

/** The local time `now` seconds after 06:40, as the page passes it. */
export function playedWall(now: number): string {
  const secs = Math.floor(now);
  return `2026-12-17T06:${String(40 + Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}+09:00`;
}

/**
 * A simulated sit played through the real core, beginning at arrival, until
 * it ends or `until` seconds pass, for tests: everything it asked for.
 */
export function playSimulatedSit(setup: SitSetup = PLAYED_SETUP, until = 200): SitAction[] {
  const sit = liveSit(setup);
  const strap = simulator(7);
  const actions: SitAction[] = [];
  for (let now = 0; now < until && sit.phase().phase !== 'done'; now += 0.05) {
    const inputs: [Parameters<typeof sit.handle>[2], Uint8Array][] = strap
      .advance(now)
      .map((packet) => [packet.kind, new Uint8Array(packet.bytes)]);
    if (sit.phase().phase === 'arrival') inputs.push(['enter', new Uint8Array()]);
    inputs.push(['tick', new Uint8Array()]);
    for (let next = inputs.shift(); next; next = inputs.shift()) {
      for (const action of sit.handle(now, playedWall(now), next[0], next[1])) {
        if (action.kind === 'send') inputs.push(['pmdControl', strap.answer(new Uint8Array(action.bytes))]);
        actions.push(action);
      }
    }
  }
  sit.release();
  strap.release();
  return actions;
}

/** The journal lines a played sit asked to keep. */
export function journalLines(actions: SitAction[]): string[] {
  return actions.flatMap((action) => (action.kind === 'journal' ? [action.line] : []));
}
