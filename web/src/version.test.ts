import { describe, expect, it } from 'vitest';
import manifest from '../package.json?raw';
import { RECORDED_BY } from './sit-flow';
import { PULSE_VERSION } from './version';

describe('the web app’s version', () => {
  it('is package.json’s, and names what recorded a sit', () => {
    // #given
    const { version } = JSON.parse(manifest) as { version: string };
    // #then
    expect([PULSE_VERSION, RECORDED_BY]).toEqual([version, `pulse ${version} (web)`]);
  });
});
