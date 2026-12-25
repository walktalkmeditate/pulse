import { el } from './dom';
import type { Song } from './song';
import type { Opened } from './types';

/** A button that plays a sit as sound, and stops it. */
export class HearButton {
  readonly element: HTMLButtonElement;

  constructor(
    private readonly song: Pick<Song, 'play' | 'stop' | 'moment'>,
    private readonly sit: Opened,
    className: string,
  ) {
    this.element = el('button', { class: className, type: 'button' });
    this.element.addEventListener('click', () => {
      if (this.moment === null) song.play(sit);
      else song.stop();
      this.say();
    });
    this.say();
  }

  /** Seconds into the sit, while it plays. */
  get moment(): number | null {
    return this.song.moment(this.sit);
  }

  /** Says what the button does now; a song ends by itself, so whoever shows the button keeps asking. */
  say(): void {
    const words = this.moment === null ? 'Hear this sit' : 'Stop';
    if (this.element.textContent !== words) this.element.textContent = words;
  }

  stop(): void {
    if (this.moment !== null) this.song.stop();
  }
}
