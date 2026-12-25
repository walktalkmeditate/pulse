/** What a canvas was asked to draw, for tests: jsdom has none of its own. */
export interface Drawn {
  calls: string[];
  restore: () => void;
}

/** Gives every canvas a 2D context that only writes down its calls, and no WebGL. */
export function recordCanvases(): Drawn {
  const calls: string[] = [];
  const gradient = { addColorStop: () => {} };
  const original = HTMLCanvasElement.prototype.getContext;
  const context = (canvas: HTMLCanvasElement) =>
    new Proxy({ canvas } as Record<string, unknown>, {
      get(target, name: string) {
        if (name in target) return target[name];
        return (...args: unknown[]) => {
          calls.push(name);
          return name.startsWith('create') ? gradient : args.length;
        };
      },
      set(target, name: string, value) {
        target[name] = value;
        return true;
      },
    });
  const contexts = new WeakMap<HTMLCanvasElement, unknown>();
  HTMLCanvasElement.prototype.getContext = function getContext(this: HTMLCanvasElement, kind: string) {
    if (kind !== '2d') return null;
    if (!contexts.has(this)) contexts.set(this, context(this));
    return contexts.get(this) as never;
  } as typeof original;
  return {
    calls,
    restore: () => {
      HTMLCanvasElement.prototype.getContext = original;
    },
  };
}
