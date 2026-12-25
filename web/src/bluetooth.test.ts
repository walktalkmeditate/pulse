import { describe, expect, it } from 'vitest';
import {
  type BluetoothLike,
  bluetoothState,
  connectStrap,
  type DeviceLike,
  isBrave,
  PMD_CONTROL,
  PMD_DATA,
  PMD_SERVICE,
  StrapProblem,
} from './bluetooth';
import { SteppedClock } from './stepped-clock';
import type { PacketKind, StrapEvents } from './strap';

class FakeCharacteristic extends EventTarget {
  value: DataView | undefined;
  notifying = false;
  refuses = false;
  writes: number[][] = [];
  constructor(
    private readonly reading: number[] = [],
    private readonly subscribing: () => void = () => {},
  ) {
    super();
  }
  async startNotifications(): Promise<FakeCharacteristic> {
    if (this.refuses) throw new DOMException('GATT operation failed for unknown reason.', 'NetworkError');
    this.subscribing();
    this.notifying = true;
    return this;
  }
  async writeValueWithResponse(value: BufferSource): Promise<void> {
    this.writes.push([...new Uint8Array(value as ArrayBuffer)]);
  }
  async readValue(): Promise<DataView> {
    return new DataView(new Uint8Array(this.reading).buffer);
  }
  emit(bytes: number[]): void {
    this.value = new DataView(new Uint8Array(bytes).buffer);
    this.dispatchEvent(new Event('characteristicvaluechanged'));
  }
}

/**
 * A strap's GATT services, made afresh for each new connection as a browser
 * makes them; while the strap stays connected, the browser gives the same ones.
 */
function services(withPmd: boolean, withHeart: boolean, subscribing: () => void): Map<string, Map<string, FakeCharacteristic>> {
  const made = new Map<string, Map<string, FakeCharacteristic>>();
  if (withHeart) made.set('heart_rate', new Map([['heart_rate_measurement', new FakeCharacteristic([], subscribing)]]));
  if (withPmd) {
    made.set(
      PMD_SERVICE,
      new Map([
        [PMD_CONTROL, new FakeCharacteristic([], subscribing)],
        [PMD_DATA, new FakeCharacteristic([], subscribing)],
      ]),
    );
  }
  made.set(
    'device_information',
    new Map([['firmware_revision_string', new FakeCharacteristic([...new TextEncoder().encode('3.1.1')])]]),
  );
  return made;
}

class FakeDevice extends EventTarget implements DeviceLike {
  connections = 0;
  attempts: number[] = [];
  failures = 0;
  /** Connections that never answer, as Chrome's can after Bluetooth restarts. */
  hangs = 0;
  /** A connection under way, which Chrome has every later connect wait on until a disconnect calls it off. */
  private pending: { promise: Promise<never>; abort: () => void } | null = null;
  /** What goes wrong at the next subscriptions, one at a time: a failure, or a drop. */
  trouble: ('fail' | 'drop')[] = [];
  /** Services whose next lookup fails, as lookups on a busy connection can. */
  busy: string[] = [];
  current = services(true, true, () => this.subscribing());
  disconnects = 0;
  constructor(
    readonly name: string,
    private readonly clock: SteppedClock,
    private readonly withPmd = true,
    private readonly withHeart = true,
  ) {
    super();
  }
  gatt = {
    connected: false,
    connect: async () => {
      this.attempts.push(this.clock.now());
      if (this.pending) return this.pending.promise;
      if (this.hangs > 0) {
        this.hangs -= 1;
        let abort = () => {};
        const promise = new Promise<never>((_, reject) => {
          abort = () => reject(new DOMException('Connection attempt was aborted.', 'AbortError'));
        });
        this.pending = { promise, abort };
        return promise;
      }
      if (this.failures > 0) {
        this.failures -= 1;
        throw new DOMException('Connection failed for unknown reason.', 'NetworkError');
      }
      if (!this.gatt.connected) {
        this.connections += 1;
        this.current = services(this.withPmd, this.withHeart, () => this.subscribing());
        this.gatt.connected = true;
      }
      return this.server;
    },
    disconnect: () => {
      this.disconnects += 1;
      this.gatt.connected = false;
      this.pending?.abort();
      this.pending = null;
    },
  };
  server = {
    getPrimaryService: async (uuid: string) => {
      const busy = this.busy.indexOf(uuid);
      if (busy >= 0) {
        this.busy.splice(busy, 1);
        throw new DOMException('GATT operation failed for unknown reason.', 'NetworkError');
      }
      const service = this.current.get(uuid);
      if (!service) throw new DOMException(`No service ${uuid}.`, 'NotFoundError');
      return {
        getCharacteristic: async (id: string) => {
          const characteristic = service.get(id);
          if (!characteristic) throw new DOMException(`No characteristic ${id}.`, 'NotFoundError');
          return characteristic;
        },
      };
    },
  };
  drop(): void {
    this.gatt.connected = false;
    this.dispatchEvent(new Event('gattserverdisconnected'));
  }
  private subscribing(): void {
    if (!this.gatt.connected) throw new DOMException('GATT Server is disconnected.', 'NetworkError');
    const next = this.trouble.shift();
    if (next === 'fail') throw new DOMException('GATT operation failed for unknown reason.', 'NetworkError');
    if (next === 'drop') {
      this.drop();
      throw new DOMException('GATT Server is disconnected.', 'NetworkError');
    }
  }
  characteristic(service: string, id: string): FakeCharacteristic {
    const found = this.current.get(service)?.get(id);
    if (!found) throw new Error(`no ${id}`);
    return found;
  }
}

/** A browser whose picker gives each of `picks` in turn, the last one from then on. */
function bluetooth(...picks: (FakeDevice | Error)[]): BluetoothLike & { asked: unknown[] } {
  const asked: unknown[] = [];
  return {
    asked,
    getAvailability: async () => true,
    requestDevice: async (options) => {
      const device = picks[Math.min(asked.length, picks.length - 1)];
      if (!device) throw new Error('nothing to pick');
      asked.push(options);
      if (device instanceof Error) throw device;
      return device;
    },
  };
}

type Heard = [PacketKind | 'disconnected' | 'reconnected', number[]];

function listener(): { heard: Heard[]; events: StrapEvents } {
  const heard: Heard[] = [];
  return {
    heard,
    events: {
      packet: (kind, bytes) => void heard.push([kind, [...bytes]]),
      disconnected: () => void heard.push(['disconnected', []]),
      reconnected: () => void heard.push(['reconnected', []]),
    },
  };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

async function problem(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof StrapProblem) return err.message;
    throw err;
  }
  throw new Error('expected a StrapProblem');
}

describe('Bluetooth on this device', () => {
  it('is missing, off or ready', async () => {
    // #given
    const answer = (available: boolean | Error): BluetoothLike => ({
      getAvailability: async () => {
        if (available instanceof Error) throw available;
        return available;
      },
      requestDevice: async () => {
        throw new Error('unused');
      },
    });
    // #when
    const states = await Promise.all([
      bluetoothState(null),
      bluetoothState(answer(false)),
      bluetoothState(answer(true)),
      bluetoothState(answer(new Error('not supported'))),
    ]);
    // #then
    expect(states).toEqual(['missing', 'off', 'ready', 'ready']);
  });

  it('tells Brave keeping Bluetooth from websites apart from Bluetooth being off', async () => {
    // #given
    const answer = (available: boolean) => ({ ...bluetooth(), getAvailability: async () => available });
    // #when
    const states = await Promise.all([bluetoothState(answer(false), true), bluetoothState(answer(true), true)]);
    // #then
    expect(states).toEqual(['kept', 'ready']);
  });

  it('knows Brave by its own mark on the navigator', () => {
    // #then
    expect([isBrave({ brave: {} } as unknown as Navigator), isBrave({} as Navigator)]).toEqual([true, false]);
  });
});

describe('connecting a strap', () => {
  it('asks the picker for heart-rate straps, and for PMD and device information if they have them', async () => {
    // #given
    const clock = new SteppedClock();
    const browser = bluetooth(new FakeDevice('Polar H10 A1B2C3D4', clock));
    // #when
    await connectStrap(browser, clock);
    // #then
    expect(browser.asked).toEqual([
      { filters: [{ services: ['heart_rate'] }], optionalServices: [PMD_SERVICE, 'device_information'] },
    ]);
  });

  it('answers nothing when the picker is cancelled', async () => {
    // #given
    const clock = new SteppedClock();
    const browser = bluetooth(new DOMException('User cancelled the requestDevice() chooser.', 'NotFoundError'));
    // #when
    const strap = await connectStrap(browser, clock);
    // #then
    expect(strap).toBeNull();
  });

  it('knows the strap’s name, its firmware, and whether it has PMD', async () => {
    // #given
    const clock = new SteppedClock();
    const browsers = [
      bluetooth(new FakeDevice('Polar H10 A1B2C3D4', clock)),
      bluetooth(new FakeDevice('Garmin HRM', clock, false)),
    ];
    // #when
    const straps = await Promise.all(browsers.map((browser) => connectStrap(browser, clock)));
    // #then
    expect(straps.map((strap) => [strap?.name, strap?.firmware, strap?.hasPmd, strap?.simulated])).toEqual([
      ['Polar H10 A1B2C3D4', '3.1.1', true, false],
      ['Garmin HRM', '3.1.1', false, false],
    ]);
  });

  it('says plainly when the strap won’t connect', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    device.failures = 1;
    // #when
    const said = await problem(connectStrap(bluetooth(device), clock));
    // #then
    expect(said).toBe(
      'Couldn’t connect to Polar H10 A1B2C3D4 (Connection failed for unknown reason.). Is it on and damp? Close Polar Beat or a watch that may be holding it.',
    );
  });

  it('says plainly when the device doesn’t send heart rate', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Some Lamp', clock, false, false);
    // #when
    const said = await problem(connectStrap(bluetooth(device), clock));
    // #then
    expect(said).toBe('That device doesn’t send heart rate.');
  });

  it('says it couldn’t connect, not that there is no heart rate, when looking for it fails', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    device.busy = ['heart_rate'];
    // #when
    const said = await problem(connectStrap(bluetooth(device), clock));
    // #then
    expect(said).toBe(
      'Couldn’t connect to Polar H10 A1B2C3D4 (GATT operation failed for unknown reason.). Is it on and damp? Close Polar Beat or a watch that may be holding it.',
    );
  });
});

describe('a connected strap', () => {
  it('passes its packets on as they come, and writes commands to the PMD control point', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const strap = await connectStrap(bluetooth(device), clock);
    const { heard, events } = listener();
    await strap?.start(events);
    // #when
    device.characteristic('heart_rate', 'heart_rate_measurement').emit([16, 64, 0, 4]);
    device.characteristic(PMD_SERVICE, PMD_CONTROL).emit([240, 2, 0, 0, 0]);
    device.characteristic(PMD_SERVICE, PMD_DATA).emit([2, 1, 2, 3]);
    await strap?.send(new Uint8Array([2, 0, 0, 1]));
    // #then
    expect(heard).toEqual([
      ['heartRate', [16, 64, 0, 4]],
      ['pmdControl', [240, 2, 0, 0, 0]],
      ['pmdData', [2, 1, 2, 3]],
    ]);
    expect(device.characteristic(PMD_SERVICE, PMD_CONTROL).writes).toEqual([[2, 0, 0, 1]]);
  });

  it('says plainly when it connects but won’t start sending', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const strap = await connectStrap(bluetooth(device), clock);
    device.characteristic('heart_rate', 'heart_rate_measurement').refuses = true;
    // #when
    const said = await problem(strap?.start(listener().events) ?? Promise.resolve());
    // #then
    expect(said).toBe(
      'Couldn’t connect to Polar H10 A1B2C3D4 (GATT operation failed for unknown reason.). Is it on and damp? Close Polar Beat or a watch that may be holding it.',
    );
  });

  it('reconnects after a drop, trying after 1, 2, 4 and 8 seconds and then every 10', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const strap = await connectStrap(bluetooth(device), clock);
    const { heard, events } = listener();
    await strap?.start(events);
    device.failures = 5;
    device.attempts = [];
    // #when
    device.drop();
    for (let i = 0; i < 50; i += 1) {
      clock.advance(1);
      await settle();
    }
    device.characteristic('heart_rate', 'heart_rate_measurement').emit([16, 60, 0, 4]);
    // #then
    expect(device.attempts).toEqual([1, 3, 7, 15, 25, 35]);
    expect(heard).toEqual([
      ['disconnected', []],
      ['reconnected', []],
      ['heartRate', [16, 60, 0, 4]],
    ]);
  });

  it('hears each packet once after a reconnect that took two tries', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const strap = await connectStrap(bluetooth(device), clock);
    const { heard, events } = listener();
    await strap?.start(events);
    device.trouble = ['fail'];
    // #when
    device.drop();
    for (let i = 0; i < 10; i += 1) {
      clock.advance(1);
      await settle();
    }
    device.characteristic('heart_rate', 'heart_rate_measurement').emit([16, 60, 0, 4]);
    // #then
    expect(heard).toEqual([
      ['disconnected', []],
      ['reconnected', []],
      ['heartRate', [16, 60, 0, 4]],
    ]);
  });

  it('keeps to one reconnect when the strap drops again while it reconnects', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const strap = await connectStrap(bluetooth(device), clock);
    const { heard, events } = listener();
    await strap?.start(events);
    device.trouble = ['drop'];
    // #when
    device.drop();
    for (let i = 0; i < 10; i += 1) {
      clock.advance(1);
      await settle();
    }
    device.characteristic('heart_rate', 'heart_rate_measurement').emit([16, 60, 0, 4]);
    // #then
    expect(heard).toEqual([
      ['disconnected', []],
      ['reconnected', []],
      ['heartRate', [16, 60, 0, 4]],
    ]);
  });

  it('keeps trying after a reconnect that finds heart rate but not yet PMD, so breath and ECG come back too', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const strap = await connectStrap(bluetooth(device), clock);
    const { heard, events } = listener();
    await strap?.start(events);
    device.busy = [PMD_SERVICE];
    // #when
    device.drop();
    for (let i = 0; i < 10; i += 1) {
      clock.advance(1);
      await settle();
    }
    device.characteristic(PMD_SERVICE, PMD_DATA).emit([2, 1, 2, 3]);
    // #then
    expect(heard).toEqual([
      ['disconnected', []],
      ['reconnected', []],
      ['pmdData', [2, 1, 2, 3]],
    ]);
  });

  it('gives up on an attempt that never answers, as Chrome’s can after Bluetooth restarts, and tries again', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const strap = await connectStrap(bluetooth(device), clock);
    const { heard, events } = listener();
    await strap?.start(events);
    device.hangs = 1;
    device.attempts = [];
    // #when
    device.drop();
    for (let i = 0; i < 30; i += 1) {
      clock.advance(1);
      await settle();
    }
    // #then
    expect([device.attempts, heard]).toEqual([
      [1, 13],
      [
        ['disconnected', []],
        ['reconnected', []],
      ],
    ]);
  });

  it('picks the strap again when asked, carrying on the sit and leaving the stuck tries alone', async () => {
    // #given
    const clock = new SteppedClock();
    const before = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const again = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const strap = await connectStrap(bluetooth(before, again), clock);
    const { heard, events } = listener();
    await strap?.start(events);
    before.hangs = Number.POSITIVE_INFINITY;
    before.attempts = [];
    before.drop();
    clock.advance(1);
    await settle();
    // #when
    const back = await strap?.pickAgain?.();
    for (let i = 0; i < 30; i += 1) {
      clock.advance(1);
      await settle();
    }
    again.characteristic('heart_rate', 'heart_rate_measurement').emit([16, 60, 0, 4]);
    // #then
    expect([back, before.attempts, again.gatt.connected, heard]).toEqual([
      'back',
      [1],
      true,
      [
        ['disconnected', []],
        ['reconnected', []],
        ['heartRate', [16, 60, 0, 4]],
      ],
    ]);
  });

  it('keeps a strap picked again when the picker gives back the same device a stuck try is waiting on', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const strap = await connectStrap(bluetooth(device), clock);
    const { heard, events } = listener();
    await strap?.start(events);
    device.hangs = 1;
    device.drop();
    clock.advance(1);
    await settle();
    // #when
    await strap?.pickAgain?.();
    for (let i = 0; i < 30; i += 1) {
      clock.advance(1);
      await settle();
    }
    // #then
    expect([device.gatt.connected, heard]).toEqual([
      true,
      [
        ['disconnected', []],
        ['reconnected', []],
      ],
    ]);
  });

  it('says it failed when the strap picked again won’t answer either, and keeps trying by itself', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const strap = await connectStrap(bluetooth(device), clock);
    const { heard, events } = listener();
    await strap?.start(events);
    device.hangs = Number.POSITIVE_INFINITY;
    device.drop();
    clock.advance(1);
    await settle();
    // #when
    const picking = strap?.pickAgain?.();
    for (let i = 0; i < 12; i += 1) {
      clock.advance(1);
      await settle();
    }
    const tries = device.attempts.length;
    for (let i = 0; i < 12; i += 1) {
      clock.advance(1);
      await settle();
    }
    // #then
    expect([await picking, heard, device.attempts.length > tries]).toEqual(['failed', [['disconnected', []]], true]);
  });

  it('stays gone when the picker is closed without choosing a strap', async () => {
    // #given
    const clock = new SteppedClock();
    const before = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const closed = new DOMException('User cancelled the requestDevice() chooser.', 'NotFoundError');
    const strap = await connectStrap(bluetooth(before, closed), clock);
    const { heard, events } = listener();
    await strap?.start(events);
    before.hangs = Number.POSITIVE_INFINITY;
    before.drop();
    clock.advance(1);
    await settle();
    // #when
    const back = await strap?.pickAgain?.();
    // #then
    expect([back, heard]).toEqual(['closed', [['disconnected', []]]]);
  });

  it('stops trying to reconnect once closed', async () => {
    // #given
    const clock = new SteppedClock();
    const device = new FakeDevice('Polar H10 A1B2C3D4', clock);
    const strap = await connectStrap(bluetooth(device), clock);
    const { events } = listener();
    await strap?.start(events);
    device.failures = 100;
    device.attempts = [];
    device.drop();
    // #when
    strap?.close();
    for (let i = 0; i < 30; i += 1) {
      clock.advance(1);
      await settle();
    }
    // #then
    expect([device.attempts, device.disconnects]).toEqual([[], 1]);
  });
});
