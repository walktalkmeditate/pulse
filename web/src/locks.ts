/** Named locks shared by this browser's tabs, so a sit in progress in one is never offered back in another. */
export interface Locks {
  /** Holds `name` until the returned function is called. */
  hold(name: string): Promise<() => void>;
  /** The names held now, by any tab. */
  held(): Promise<Set<string>>;
}

/** The name of the lock a tab holds while sit `id` is in progress. */
export function sitLock(id: string): string {
  return `pulse-sit-${id}`;
}

/** This browser's Web Locks; where there are none, nothing is held and nothing is guarded. */
export function browserLocks(nav: Navigator): Locks {
  const locks = (nav as Navigator & { locks?: LockManager }).locks;
  if (!locks) return { hold: async () => () => {}, held: async () => new Set() };
  return {
    hold: (name) =>
      new Promise((resolve) => {
        void locks.request(
          name,
          () =>
            new Promise<void>((release) => {
              resolve(() => release());
            }),
        );
      }),
    held: async () => new Set(((await locks.query()).held ?? []).flatMap((lock) => (lock.name ? [lock.name] : []))),
  };
}
