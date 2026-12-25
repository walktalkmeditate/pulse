import type { Clock } from './clock';
import type { PacketKind, Picked, Strap, StrapEvents } from './strap';

export const PMD_SERVICE = 'fb005c80-02e7-f387-1cad-8acd2d8df0c8';
export const PMD_CONTROL = 'fb005c81-02e7-f387-1cad-8acd2d8df0c8';
export const PMD_DATA = 'fb005c82-02e7-f387-1cad-8acd2d8df0c8';
const HEART_RATE = 'heart_rate';
const MEASUREMENT = 'heart_rate_measurement';
const DEVICE_INFORMATION = 'device_information';
const FIRMWARE = 'firmware_revision_string';
const RETRY_MS = [1000, 2000, 4000, 8000];
const RETRY_EVERY_MS = 10_000;
const CONNECT_LIMIT_MS = 10_000;
const PICK = { filters: [{ services: [HEART_RATE] }], optionalServices: [PMD_SERVICE, DEVICE_INFORMATION] };
const UNNAMED = 'the strap';

/** The few parts of Web Bluetooth a strap needs; TypeScript's DOM types don't include it. */
export interface BluetoothLike {
  getAvailability(): Promise<boolean>;
  requestDevice(options: { filters: { services: string[] }[]; optionalServices: string[] }): Promise<DeviceLike>;
}

export interface DeviceLike extends EventTarget {
  readonly name?: string;
  readonly gatt?: GattLike;
}

interface GattLike {
  connect(): Promise<ServerLike>;
  disconnect(): void;
}

interface ServerLike {
  getPrimaryService(uuid: string): Promise<{ getCharacteristic(uuid: string): Promise<CharacteristicLike> }>;
}

interface CharacteristicLike extends EventTarget {
  readonly value?: DataView;
  startNotifications(): Promise<unknown>;
  writeValueWithResponse(value: BufferSource): Promise<void>;
  readValue(): Promise<DataView>;
}

/** Why a strap couldn't be connected, in words to show. */
export class StrapProblem extends Error {}

export type BluetoothState = 'missing' | 'off' | 'kept' | 'ready';

/** This browser's Web Bluetooth, if it has one. */
export function bluetoothOf(nav: Navigator): BluetoothLike | null {
  return (nav as Navigator & { bluetooth?: BluetoothLike }).bluetooth ?? null;
}

export function isBrave(nav: Navigator): boolean {
  return 'brave' in nav;
}

/**
 * Whether a strap can be connected here: no Web Bluetooth, Bluetooth off or
 * missing, kept from websites by the browser, or ready. Brave has Web Bluetooth
 * but says there is none to use until its flag for it is turned on.
 */
export async function bluetoothState(bluetooth: BluetoothLike | null, brave = false): Promise<BluetoothState> {
  if (!bluetooth) return 'missing';
  try {
    if (await bluetooth.getAvailability()) return 'ready';
    return brave ? 'kept' : 'off';
  } catch {
    return 'ready';
  }
}

/**
 * Opens the browser's picker for a heart-rate strap and connects to the one
 * chosen; nothing when the picker is cancelled. A strap without the PMD
 * service records heartbeats only.
 */
export async function connectStrap(bluetooth: BluetoothLike, clock: Clock): Promise<Strap | null> {
  let device: DeviceLike;
  try {
    device = await bluetooth.requestDevice(PICK);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotFoundError') return null;
    throw new StrapProblem(`Couldn’t open the strap picker (${reasonOf(err)}).`);
  }
  const name = device.name ?? UNNAMED;
  const offered = device.gatt;
  if (!offered) throw couldntConnect(name, new Error('it offers no connection'));
  let gatt: GattLike = offered;
  let server: ServerLike;
  try {
    server = await gatt.connect();
  } catch (err) {
    throw couldntConnect(name, err);
  }
  let links: Links;
  try {
    links = await linksOf(server);
  } catch (err) {
    gatt.disconnect();
    throw err instanceof StrapProblem ? err : couldntConnect(name, err);
  }
  const firmware = await firmwareOf(server);
  const hasPmd = links.control !== null;
  let events: StrapEvents | null = null;
  let closed = false;
  let reconnecting = false;
  let droppedAgain = false;
  // Each drop's reconnecting, and each pick, is a new generation; tries left over from an older one stand down.
  let generation = 0;
  const heard = new WeakSet<CharacteristicLike>();

  const listen = (found: Links) => {
    for (const [kind, characteristic] of found.listened) {
      if (heard.has(characteristic)) continue;
      heard.add(characteristic);
      characteristic.addEventListener('characteristicvaluechanged', () => {
        const view = characteristic.value;
        if (view) events?.packet(kind, new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength)));
      });
    }
  };
  const subscribe = async (found: Links) => {
    listen(found);
    for (const [, characteristic] of found.listened) await characteristic.startNotifications();
  };
  const wait = (ms: number) => new Promise<void>((resolve) => clock.after(ms, resolve));
  /**
   * `trying`'s connection, or a failure after CONNECT_LIMIT_MS: after Bluetooth
   * restarts, Chrome's connect can wait for good. A try of an older generation
   * leaves the connection alone, since the picker may give back the same device.
   */
  const connected = (trying: GattLike, mine: number) =>
    new Promise<ServerLike>((resolve, reject) => {
      const cancel = clock.after(CONNECT_LIMIT_MS, () => {
        if (mine === generation) trying.disconnect();
        reject(new Error('the strap didn’t answer'));
      });
      trying.connect().then(
        (answer) => {
          cancel();
          resolve(answer);
        },
        (err: unknown) => {
          cancel();
          reject(err);
        },
      );
    });
  const reconnect = async () => {
    reconnecting = true;
    generation += 1;
    const mine = generation;
    for (let attempt = 0; ; attempt += 1) {
      await wait(RETRY_MS[attempt] ?? RETRY_EVERY_MS);
      if (closed || mine !== generation) break;
      droppedAgain = false;
      try {
        const found = await linksOf(await connected(gatt, mine));
        if (mine !== generation) break;
        if (hasPmd && found.control === null) continue;
        links = found;
        await subscribe(links);
        if (droppedAgain) continue;
        events?.reconnected();
        break;
      } catch {
        // Keep trying until the strap comes back, is picked again, or the sit ends.
      }
    }
    if (mine === generation) reconnecting = false;
  };
  const dropped = () => {
    if (closed) return;
    if (reconnecting) {
      droppedAgain = true;
      return;
    }
    events?.disconnected();
    void reconnect();
  };

  return {
    name,
    firmware,
    hasPmd,
    simulated: false,
    async start(listener) {
      events = listener;
      device.addEventListener('gattserverdisconnected', dropped);
      try {
        await subscribe(links);
      } catch (err) {
        throw couldntConnect(name, err);
      }
    },
    async pickAgain(): Promise<Picked> {
      let picked: DeviceLike;
      try {
        picked = await bluetooth.requestDevice(PICK);
      } catch (err) {
        return err instanceof DOMException && err.name === 'NotFoundError' ? 'closed' : 'failed';
      }
      const offer = picked.gatt;
      if (!offer || closed) return 'failed';
      generation += 1;
      const mine = generation;
      // Chrome may give back the device a stuck try is connecting; that try is called off first, or this connect waits on it.
      offer.disconnect();
      try {
        const found = await linksOf(await connected(offer, mine));
        if (closed || mine !== generation) return 'failed';
        device.removeEventListener('gattserverdisconnected', dropped);
        device = picked;
        gatt = offer;
        device.addEventListener('gattserverdisconnected', dropped);
        links = found;
        await subscribe(links);
      } catch {
        if (mine === generation && !closed) void reconnect();
        return 'failed';
      }
      reconnecting = false;
      events?.reconnected();
      return 'back';
    },
    async send(command) {
      if (!links.control) throw new Error(`${name} has no PMD control point`);
      await links.control.writeValueWithResponse(new Uint8Array(command));
    },
    close() {
      closed = true;
      events = null;
      device.removeEventListener('gattserverdisconnected', dropped);
      gatt?.disconnect();
    },
  };
}

function couldntConnect(name: string, err: unknown): StrapProblem {
  return new StrapProblem(
    `Couldn’t connect to ${name} (${reasonOf(err)}). Is it on and damp? Close Polar Beat or a watch that may be holding it.`,
  );
}

interface Links {
  listened: [PacketKind, CharacteristicLike][];
  control: CharacteristicLike | null;
}

async function linksOf(server: ServerLike): Promise<Links> {
  let measurement: CharacteristicLike;
  try {
    measurement = await (await server.getPrimaryService(HEART_RATE)).getCharacteristic(MEASUREMENT);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotFoundError') throw new StrapProblem('That device doesn’t send heart rate.');
    throw err;
  }
  const listened: [PacketKind, CharacteristicLike][] = [['heartRate', measurement]];
  try {
    const pmd = await server.getPrimaryService(PMD_SERVICE);
    const control = await pmd.getCharacteristic(PMD_CONTROL);
    listened.push(['pmdControl', control], ['pmdData', await pmd.getCharacteristic(PMD_DATA)]);
    return { listened, control };
  } catch {
    return { listened, control: null };
  }
}

async function firmwareOf(server: ServerLike): Promise<string | null> {
  try {
    const view = await (await (await server.getPrimaryService(DEVICE_INFORMATION)).getCharacteristic(FIRMWARE)).readValue();
    return new TextDecoder().decode(view).replace(/\0+$/, '').trim() || null;
  } catch {
    return null;
  }
}

function reasonOf(err: unknown): string {
  return err instanceof Error || err instanceof DOMException ? err.message : String(err);
}
