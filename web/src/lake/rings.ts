/** As many rings as the water shader bends light around at once. */
export const MOST_RINGS = 16;
const SWELL_REACH = 0.3;
const SHIFT_REACH = 0.5;
const SHIFT = 0.016;

export type RingKind = 'beat' | 'bell' | 'touch' | 'landing';

/** A ring's strongest, its speed in units a second, and its life in seconds. */
const KINDS: Record<RingKind, { most: number; speed: number; life: number }> = {
  beat: { most: 0.85, speed: 0.5, life: 5.5 },
  bell: { most: 1.4, speed: 0.55, life: 5 },
  touch: { most: 0.5, speed: 0.6, life: 2.2 },
  landing: { most: 1, speed: 0.6, life: 3.5 },
};

export interface Ring {
  x: number;
  z: number;
  reach: number;
  strength: number;
}

export class Rings {
  private born: { x: number; z: number; kind: RingKind; at: number }[] = [];
  private now: Ring[] = [];

  add(x: number, z: number, kind: RingKind, now: number): void {
    this.born.push({ x, z, kind, at: now });
    if (this.born.length > MOST_RINGS) this.born.shift();
  }

  /** The rings as they are at `now`; the ones that have faded are let go. */
  at(now: number): Ring[] {
    this.born = this.born.filter(({ kind, at }) => now - at < KINDS[kind].life);
    this.now = this.born.map(({ x, z, kind, at }) => {
      const { most, speed, life } = KINDS[kind];
      const age = now - at;
      const reach = age * speed;
      return { x, z, reach, strength: most * Math.min(1, reach / SWELL_REACH) * (1 - age / life) ** 1.5 };
    });
    return this.now;
  }

  /** How far the rings push a point outward, `r` from the stone at `x`, `z`, as of the last `at`. */
  shift(r: number, x: number, z: number): number {
    let pushed = 0;
    for (const ring of this.now) {
      const d = (ring.x === 0 && ring.z === 0 ? r : Math.hypot(x - ring.x, z - ring.z)) - ring.reach;
      if (Math.abs(d) < SHIFT_REACH) pushed += ring.strength * Math.exp(-d * d * 42) * Math.sin(d * 34) * SHIFT;
    }
    return pushed;
  }

  clear(): void {
    this.born = [];
    this.now = [];
  }
}
