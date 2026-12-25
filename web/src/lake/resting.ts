import type { Lake } from './lake';

/** Lets the lake rest while the paper below it covers the screen, until the function it returns is called. */
export function restUnderPaper(lake: Pick<Lake, 'rest'>): () => void {
  let covered = false;
  const follow = () => {
    if ((scrollY >= innerHeight) === covered) return;
    covered = !covered;
    lake.rest(covered);
  };
  addEventListener('scroll', follow, { passive: true });
  return () => removeEventListener('scroll', follow);
}
