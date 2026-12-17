import { describe, expect, it } from 'vitest';
import { parseRoute, sitHref } from './routes';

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
});
