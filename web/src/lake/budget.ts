const SLOW_MS = 25;
const PATIENCE_MS = 2000;
/** A longer gap is a tab that was hidden, not a slow frame. */
const AWAY_MS = 500;
const FORGIVENESS = 4;

/**
 * Whether the device keeps up with moving water during a sit. Two seconds of
 * slow frames still it for the rest of the sit; quick frames earn time back.
 */
export class Budget {
  private slowFor = 0;
  private spent = false;

  frame(ms: number): 'moving' | 'still' {
    if (ms < AWAY_MS) this.slowFor = ms > SLOW_MS ? this.slowFor + ms : Math.max(0, this.slowFor - ms * FORGIVENESS);
    if (this.slowFor >= PATIENCE_MS) this.spent = true;
    return this.spent ? 'still' : 'moving';
  }

  restart(): void {
    this.slowFor = 0;
    this.spent = false;
  }
}
