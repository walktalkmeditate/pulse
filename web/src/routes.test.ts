import { describe, expect, it } from 'vitest';
import { exampleSeals } from './lake/examples';
import { BEGIN_HREF, exampleHref, EXAMPLES, MINUTE_HREF, parseRoute, practiceHref, sitHref } from './routes';

describe('routes', () => {
  it('opens on the wall', () => {
    expect(parseRoute('')).toEqual({ page: 'wall' });
    expect(parseRoute('#/')).toEqual({ page: 'wall' });
    expect(parseRoute('#/elsewhere')).toEqual({ page: 'wall' });
  });

  it('links to a sit by its file name', () => {
    const file = '2026-12-17_0640_open awareness.pulse.json';
    expect(parseRoute(sitHref(file))).toEqual({ page: 'sit', file });
  });

  it('treats a broken sit link as the wall', () => {
    expect(parseRoute('#/sit/%E0%A4%A')).toEqual({ page: 'wall' });
    expect(parseRoute('#/sit/')).toEqual({ page: 'wall' });
  });

  it('links to a practice by its name, however it is written', () => {
    // #given
    const names = ['zazen', 'open awareness', 'metta & <b>kindness</b>', 'walking/slow 100%', 'walking "slow"'];
    // #when
    const routes = names.map((name) => parseRoute(practiceHref(name)));
    // #then
    expect(routes).toEqual(names.map((name) => ({ page: 'practice', name })));
  });

  it('opens Begin a sit', () => {
    // #given
    const hash = BEGIN_HREF;
    // #when
    const route = parseRoute(hash);
    // #then
    expect([hash, route]).toEqual(['#/begin', { page: 'begin' }]);
  });

  it('opens the minute without a strap', () => {
    // #given
    const hash = MINUTE_HREF;
    // #when
    const route = parseRoute(hash);
    // #then
    expect([hash, route]).toEqual(['#/minute', { page: 'minute' }]);
  });

  it('opens each of the examples, and no other', () => {
    // #given
    const all = Array.from({ length: EXAMPLES }, (_, i) => i + 1);
    // #then
    expect(EXAMPLES).toBe(exampleSeals().length);
    expect(all.map((n) => parseRoute(exampleHref(n)))).toEqual(all.map((n) => ({ page: 'example', n })));
    for (const hash of ['#/example/0', `#/example/${EXAMPLES + 1}`, '#/example/x', '#/example/01', '#/example/']) {
      expect(parseRoute(hash)).toEqual({ page: 'wall' });
    }
  });

  it('treats a broken practice link as the wall', () => {
    // #given
    const broken = ['#/practice/%E0%A4%A', '#/practice/'];
    // #when
    const routes = broken.map(parseRoute);
    // #then
    expect(routes).toEqual([{ page: 'wall' }, { page: 'wall' }]);
  });
});
