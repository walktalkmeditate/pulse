import { describe, expect, it } from 'vitest';
import { later, localTime } from './clock';
import { SteppedClock } from './stepped-clock';

describe('local time', () => {
  it('is written as the CLI writes it, to the second, with its offset', () => {
    // #given
    const moment = new Date(Date.UTC(2026, 11, 16, 21, 40, 5, 900));
    // #when
    const times = [localTime(moment, 540), localTime(moment, -480), localTime(moment, 0), localTime(moment, 330)];
    // #then
    expect(times).toEqual([
      '2026-12-17T06:40:05+09:00',
      '2026-12-16T13:40:05-08:00',
      '2026-12-16T21:40:05+00:00',
      '2026-12-17T03:10:05+05:30',
    ]);
  });

  it('runs on from a start, keeping the start’s offset, across midnight', () => {
    // #given
    const starts = ['2026-12-17T06:40:00+09:00', '2026-12-31T23:50:00-08:00', '2026-12-17T06:40:00Z'];
    // #when
    const ends = starts.map((start) => later(start, 1265.6));
    // #then
    expect(ends).toEqual(['2026-12-17T07:01:05+09:00', '2027-01-01T00:11:05-08:00', '2026-12-17T07:01:05+00:00']);
  });
});

describe('the stepped clock tests use', () => {
  it('runs timers in time order as it is stepped, until it stalls', () => {
    // #given
    const clock = new SteppedClock();
    const ran: string[] = [];
    clock.every(100, () => ran.push(`tick ${clock.now().toFixed(1)}`));
    clock.after(250, () => ran.push(`once ${clock.now().toFixed(2)}`));
    // #when
    clock.advance(0.3);
    clock.stall();
    clock.advance(1);
    // #then
    expect(ran).toEqual(['tick 0.1', 'tick 0.2', 'once 0.25', 'tick 0.3']);
    expect([clock.now(), clock.wall()]).toEqual([1.3, '2026-12-17T06:40:01+09:00']);
  });
});
