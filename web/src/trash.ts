import type { SessionStore } from './store';

export interface Feedback {
  show(message: string, undo?: () => Promise<void>): void;
  goTo(hash: string): void;
}

/**
 * Deleting a sit moves it to the trash and returns to the wall with an undo.
 * If the move fails, the sit stays where it was and the page says why.
 */
export async function trashWithUndo(
  store: Pick<SessionStore, 'trash' | 'restore'>,
  file: string,
  feedback: Feedback,
): Promise<void> {
  let name: string;
  try {
    name = await store.trash(file);
  } catch (err) {
    feedback.show(err instanceof Error ? err.message : String(err));
    return;
  }
  feedback.goTo('#/');
  feedback.show('moved to trash', async () => {
    try {
      await store.restore(name);
      feedback.goTo('#/');
    } catch (err) {
      feedback.show(err instanceof Error ? err.message : String(err));
    }
  });
}
