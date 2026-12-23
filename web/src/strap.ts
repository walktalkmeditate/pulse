import type { Clock } from './clock';
import type { SimCore } from './wasm';

export type PacketKind = 'heartRate' | 'pmdControl' | 'pmdData';

export interface StrapEvents {
  packet(kind: PacketKind, bytes: Uint8Array): void;
  disconnected(): void;
  reconnected(): void;
}

/**
 * What picking a strap again came to: it's back, with `reconnected` sent; the
 * picker closed without one; or it wouldn't connect, as after the computer's
 * Bluetooth restarts, when Chrome can't reach it again until the page reloads.
 */
export type Picked = 'back' | 'closed' | 'failed';

/** A strap as a sit uses it, whether over Bluetooth or simulated. */
export interface Strap {
  readonly name: string;
  readonly firmware: string | null;
  readonly hasPmd: boolean;
  readonly simulated: boolean;
  /** Starts the strap's packets flowing to `events`. */
  start(events: StrapEvents): Promise<void>;
  /** Writes a command to the PMD control point; its answer arrives as a `pmdControl` packet. */
  send(command: Uint8Array): Promise<void>;
  /**
   * Opens the browser's strap picker again, for a strap that dropped and won't
   * come back by itself; call it on a click or a key.
   */
  pickAgain?(): Promise<Picked>;
  close(): void;
}

const SIMULATED_NAME = 'Simulated H10';
const SIMULATED_FIRMWARE = 'simulated';
const TICK_MS = 100;

/**
 * The core's simulated strap, ticking against `clock` every 100 ms as
 * `pulse sit --simulate` does. Answers to commands arrive a moment after
 * they are sent, as a real strap's do.
 */
export function simulatedStrap(core: SimCore, clock: Clock): Strap {
  const began = clock.now();
  let events: StrapEvents | null = null;
  let stop: (() => void) | null = null;
  let closed = false;
  return {
    name: SIMULATED_NAME,
    firmware: SIMULATED_FIRMWARE,
    hasPmd: true,
    simulated: true,
    async start(listener) {
      events = listener;
      stop = clock.every(TICK_MS, () => {
        for (const packet of core.advance(clock.now() - began)) {
          listener.packet(packet.kind, new Uint8Array(packet.bytes));
        }
      });
    },
    async send(command) {
      const answer = core.answer(command);
      queueMicrotask(() => events?.packet('pmdControl', answer));
    },
    close() {
      if (closed) return;
      closed = true;
      stop?.();
      events = null;
      core.release();
    },
  };
}
