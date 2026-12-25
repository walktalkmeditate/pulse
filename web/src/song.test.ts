import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudio } from './fake-audio';
import { madeSit } from './made-sit';
import { scoreOf } from './score';
import { Song } from './song';

const breaths = Array.from({ length: 120 }, (_, i): [number, number, boolean] => [i * 10, 3, i % 2 === 0]);
const sit = madeSit({ duration: 1200, bpm: () => 60, breaths, movements: [600] });
const LEAD = 0.12;

let audio: FakeAudio;
let song: Song;
let ticking: (() => void) | null;

beforeEach(() => {
  vi.useFakeTimers();
  audio = new FakeAudio();
  ticking = null;
  song = new Song(
    () => audio.like,
    (run) => {
      ticking = run;
      return () => {
        ticking = null;
      };
    },
  );
  return () => vi.useRealTimers();
});

function pass(secs: number): void {
  for (let gone = 0; gone < secs - 1e-9; gone += 0.5) {
    audio.currentTime += 0.5;
    ticking?.();
  }
}

describe('the song of a sit', () => {
  it('says where in the sit it is', () => {
    // #given
    song.play(sit);
    // #when
    const moments = [0, 10, 20].map((secs) => {
      pass(secs);
      return song.moment(sit)!;
    });
    // #then
    expect(moments).toEqual([0, 10, 30].map((secs) => expect.closeTo((Math.max(0, secs - LEAD) / 40) * 1200, 1)));
  });

  it('plays one sit, and no other', () => {
    // #when
    song.play(sit);
    // #then
    expect(song.moment(madeSit({ duration: 1200 }))).toBeNull();
  });

  it('makes its sounds a few seconds ahead, not all at once', () => {
    // #given
    song.play(sit);
    const atFirst = audio.sounded.length;
    // #when
    pass(20);
    const halfway = audio.sounded.length;
    pass(20);
    // #then
    expect(atFirst).toBeLessThan(60);
    expect(halfway).toBeGreaterThan(atFirst + 100);
    expect(audio.sounded.length).toBeGreaterThan(halfway + 100);
    for (const { from } of audio.sounded) expect(from).toBeGreaterThanOrEqual(10);
  });

  it('plays every note once', () => {
    // #given
    const { notes } = scoreOf(sit);
    // #when
    song.play(sit);
    pass(44);
    const starts = audio.sounded.filter(({ hz }) => hz === notes[0]!.hz).map(({ from }) => from - 10 - LEAD);
    // #then
    expect(starts).toEqual(notes.map(({ at }) => expect.closeTo(at, 6)));
  });

  it('ends by itself once the last bowl has faded', () => {
    // #given
    song.play(sit);
    // #when
    pass(41);
    const fading = song.moment(sit);
    pass(6);
    // #then
    expect(fading).toBe(1200);
    expect(song.moment(sit)).toBeNull();
    expect(ticking).toBeNull();
  });

  it('fades when stopped, then lets go of the sound', () => {
    // #given
    song.play(sit);
    pass(10);
    const now = audio.currentTime;
    // #when
    song.stop();
    const letGoAtOnce = audio.disconnected;
    vi.advanceTimersByTime(1000);
    // #then
    expect(song.moment(sit)).toBeNull();
    expect(audio.faded).toContain(now);
    expect([letGoAtOnce, audio.disconnected]).toEqual([0, 1]);
    expect(audio.sounded.every(({ to }) => to < now + 9)).toBe(true);
    expect(ticking).toBeNull();
  });

  it('stops one sit to play another', () => {
    // #given
    const other = madeSit({ duration: 600, bpm: () => 70 });
    song.play(sit);
    // #when
    song.play(other);
    // #then
    expect([song.moment(sit), song.moment(other)]).toEqual([null, 0]);
  });

  it('wakes a sleeping audio context', () => {
    // #given
    audio.state = 'suspended';
    // #when
    song.play(sit);
    // #then
    expect(audio.state).toBe('running');
  });

  it('is silent where the browser has no audio, and can be stopped', () => {
    // #given
    const mute = new Song(() => null);
    // #when
    mute.play(sit);
    // #then
    expect(mute.moment(sit)).toBeNull();
    expect(() => mute.stop()).not.toThrow();
  });
});
