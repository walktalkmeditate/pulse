import { describe, expect, it } from 'vitest';
import { trashWithUndo } from './trash';
import { StoreError } from './store';

function fakeStore(failTrash = false) {
  const calls: string[] = [];
  return {
    calls,
    trash: async (file: string) => {
      calls.push(`trash ${file}`);
      if (failTrash) throw new StoreError('failed', "couldn't move it");
      return 'in-trash.pulse.json';
    },
    restore: async (name: string) => {
      calls.push(`restore ${name}`);
      return 'back.pulse.json';
    },
  };
}

describe('deleting a sit', () => {
  it('moves it to the trash, goes back to the wall, and offers undo', async () => {
    const store = fakeStore();
    const shown: { message: string; undo?: () => Promise<void> }[] = [];
    const moves: string[] = [];
    await trashWithUndo(store, 'a.pulse.json', {
      show: (message, undo) => void shown.push({ message, undo }),
      goTo: (hash) => void moves.push(hash),
    });
    expect(store.calls).toEqual(['trash a.pulse.json']);
    expect(moves).toEqual(['#/']);
    expect(shown[0]?.message).toBe('moved to trash');
    await shown[0]?.undo?.();
    expect(store.calls).toEqual(['trash a.pulse.json', 'restore in-trash.pulse.json']);
    expect(moves).toEqual(['#/', '#/']);
  });

  it('keeps the sit where it was and says why when the move fails', async () => {
    const store = fakeStore(true);
    const shown: { message: string; undo?: () => Promise<void> }[] = [];
    const moves: string[] = [];
    await trashWithUndo(store, 'a.pulse.json', {
      show: (message, undo) => void shown.push({ message, undo }),
      goTo: (hash) => void moves.push(hash),
    });
    expect(moves).toEqual([]);
    expect(shown).toEqual([{ message: "couldn't move it", undo: undefined }]);
  });
});
