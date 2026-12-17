import { describe, expect, it } from 'vitest';
import { downloadName } from './downloads';

describe('download names', () => {
  it('name the sit by its local start, practice, and kind', () => {
    expect(downloadName('2026-12-17T06:40:00+09:00', 'zazen', 'hanko', 'png')).toBe(
      'pulse-2026-12-17-0640-zazen-hanko.png',
    );
    expect(downloadName('2026-12-16T21:10:00-08:00', 'body-scan', 'plotter', 'svg')).toBe(
      'pulse-2026-12-16-2110-body-scan-plotter.svg',
    );
  });

  it('keep any practice name safe for a file name', () => {
    expect(downloadName('2026-12-17T06:40:00Z', 'Open Awareness / evening!', 'seal', 'png')).toBe(
      'pulse-2026-12-17-0640-open-awareness-evening-seal.png',
    );
    expect(downloadName('2026-12-17T06:40:00Z', '../..', 'seal', 'png')).toBe('pulse-2026-12-17-0640-sit-seal.png');
  });
});
