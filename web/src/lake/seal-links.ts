import { el } from '../dom';
import { putBeside } from './captions';
import type { Placed } from './floating';

const LEAST_TARGET = 26;
const TAG_GAP = 12;

export interface SealLink {
  id: string;
  href: string;
  /** What it is called, to a pointer over it and to a screen reader. */
  name: string;
}

/** A real link over each floating seal, so that touch, mouse and keyboard all reach it, and a tag that names it. */
export class SealLinks {
  readonly element: HTMLElement;
  readonly tag = el('p', { class: 'tag', 'aria-hidden': 'true', hidden: '' });
  private readonly links: Map<string, HTMLAnchorElement>;
  private named: string | null = null;

  /** `focused` is called when the keyboard comes to one. */
  constructor(
    label: string,
    seals: SealLink[],
    private readonly focused: () => void = () => {},
  ) {
    this.links = new Map(seals.map((seal) => [seal.id, this.link(seal)]));
    this.element = el('nav', { class: 'afloat', 'aria-label': label }, ...this.links.values());
  }

  /** Lays each link over its seal as it lies in this frame, while the seals are `shown`. */
  follow(seals: Placed[], shown: boolean): void {
    const placed = new Map(seals.map((seal) => [seal.id, seal]));
    for (const [id, link] of this.links) {
      const seal = placed.get(id);
      link.hidden = !seal || !shown;
      if (seal && !link.hidden) lay(link, seal);
    }
    const named = this.named === null || !shown ? undefined : placed.get(this.named);
    this.tag.hidden = !named;
    if (named) putBeside(this.tag, named.x, named.y - named.ry - TAG_GAP - this.tag.offsetHeight, 1);
  }

  /** Names nothing until something is pointed at again. */
  forget(): void {
    this.named = null;
  }

  private link({ id, href, name }: SealLink): HTMLAnchorElement {
    const link = el('a', { href, 'aria-label': name, hidden: '' });
    const point = () => {
      this.named = id;
      this.tag.textContent = name;
    };
    const unpoint = () => {
      if (this.named === id) this.named = null;
    };
    link.addEventListener('pointerenter', point);
    link.addEventListener('pointerleave', unpoint);
    link.addEventListener('focus', () => {
      if (!link.matches(':focus-visible')) return;
      point();
      this.focused();
    });
    link.addEventListener('blur', unpoint);
    return link;
  }
}

function lay(link: HTMLElement, { x, y, rx, ry }: Placed): void {
  const [width, height] = [2 * rx, Math.max(LEAST_TARGET, 2 * ry)];
  link.style.width = `${width.toFixed(1)}px`;
  link.style.height = `${height.toFixed(1)}px`;
  link.style.transform = `translate(${(x - width / 2).toFixed(1)}px, ${(y - height / 2).toFixed(1)}px)`;
}
