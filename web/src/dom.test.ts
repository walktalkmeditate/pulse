import { describe, expect, it } from 'vitest';
import { spans } from './dom';

describe('messages on the page', () => {
  it('set commands in backticks as code', () => {
    expect(spans("This page's key no longer works. Run `pulse open` again.")).toEqual([
      { code: false, text: "This page's key no longer works. Run " },
      { code: true, text: 'pulse open' },
      { code: false, text: ' again.' },
    ]);
  });

  it('leave plain messages and stray backticks as text', () => {
    expect(spans('moved to trash')).toEqual([{ code: false, text: 'moved to trash' }]);
    expect(spans('a `b')).toEqual([{ code: false, text: 'a `b' }]);
    expect(spans('`pulse sit`')).toEqual([{ code: true, text: 'pulse sit' }]);
  });
});
