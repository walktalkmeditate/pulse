import { Journals } from './journal';
import { openDatabase } from './idb';

/** How many more chunks the browser has room for; tests change it as a sit goes. */
export interface Room {
  left: number;
}

function bound<T extends object>(target: T, key: string | symbol): unknown {
  const value = Reflect.get(target, key, target);
  return typeof value === 'function' ? value.bind(target) : value;
}

/** Journals in a browser that refuses new chunks, as a full one does, once `room` runs out. */
export async function journalsWithRoom(factory: IDBFactory, room: Room): Promise<Journals> {
  const db = await openDatabase(factory);
  const store = (tx: IDBTransaction, name: string) =>
    new Proxy(tx.objectStore(name), {
      get: (target, key) =>
        key === 'add'
          ? (value: unknown) => {
              if (room.left <= 0) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
              room.left -= 1;
              return target.add(value);
            }
          : bound(target, key),
    });
  const transaction = (...args: Parameters<IDBDatabase['transaction']>) => {
    const tx = db.transaction(...args);
    return new Proxy(tx, { get: (target, key) => (key === 'objectStore' ? (name: string) => store(target, name) : bound(target, key)) });
  };
  return new Journals(new Proxy(db, { get: (target, key) => (key === 'transaction' ? transaction : bound(target, key)) }));
}
