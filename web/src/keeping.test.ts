// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { dismissKeepNote, keepNote, needsKeepNote } from './keeping';

type Answer = boolean | Error;

function browser(persisted: Answer, persist: Answer): { asked: number; storage: Pick<StorageManager, 'persisted' | 'persist'> } {
  const answer = async (value: Answer) => {
    if (value instanceof Error) throw value;
    return value;
  };
  const probe = {
    asked: 0,
    storage: {
      persisted: () => answer(persisted),
      persist: () => {
        probe.asked += 1;
        return answer(persist);
      },
    },
  };
  return probe;
}

function prefs(): Pick<Storage, 'getItem' | 'setItem'> {
  const kept = new Map<string, string>();
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value) };
}

describe('keeping sits for good', () => {
  it('asks the browser to keep its storage, and needs no note when it agrees', async () => {
    // #given
    const probe = browser(false, true);
    // #when
    const needed = await needsKeepNote(probe.storage, prefs(), true);
    // #then
    expect([needed, probe.asked]).toEqual([false, 1]);
  });

  it('needs the note when the browser says no', async () => {
    // #given
    const probe = browser(false, false);
    // #when
    const needed = await needsKeepNote(probe.storage, prefs(), true);
    // #then
    expect(needed).toBe(true);
  });

  it('asks nothing more, and needs no note, when the storage is already kept', async () => {
    // #given
    const probe = browser(true, false);
    // #when
    const needed = await needsKeepNote(probe.storage, prefs(), true);
    // #then
    expect([needed, probe.asked]).toEqual([false, 0]);
  });

  it('needs the note when the browser can’t be asked', async () => {
    // #given
    const failing = browser(new Error('not allowed'), new Error('not allowed'));
    // #when
    const needed = [await needsKeepNote(undefined, prefs(), true), await needsKeepNote(failing.storage, prefs(), true)];
    // #then
    expect(needed).toEqual([true, true]);
  });

  it('only asks when told to, as when the page is first drawn', async () => {
    // #given
    const probe = browser(false, true);
    // #when
    const needed = await needsKeepNote(probe.storage, prefs(), false);
    // #then
    expect([needed, probe.asked]).toEqual([true, 0]);
  });

  it('never needs the note again once it is dismissed, though it still asks', async () => {
    // #given
    const probe = browser(false, false);
    const saved = prefs();
    dismissKeepNote(saved);
    // #when
    const needed = await needsKeepNote(probe.storage, saved, true);
    // #then
    expect([needed, probe.asked]).toEqual([false, 1]);
  });

  it('says what may happen, offers the export, and can be dismissed', () => {
    // #given
    const done: string[] = [];
    const note = keepNote(
      () => done.push('export'),
      () => done.push('dismiss'),
    );
    // #when
    const buttons = [...note.querySelectorAll('button')];
    for (const button of buttons) button.click();
    // #then
    expect(note.textContent).toBe(
      'This browser may clear your sits when it runs short of space. Export them now and then to keep a copy. Got it',
    );
    expect(buttons.map((button) => button.textContent)).toEqual(['Export them', 'Got it']);
    expect(done).toEqual(['export', 'dismiss']);
  });
});
