type Child = Node | string | null | undefined | false;

/** Builds an element. Strings become text nodes, never markup. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Record<string, string>> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value !== undefined) node.setAttribute(name, value);
  }
  for (const child of children) {
    if (child) node.append(child);
  }
  return node;
}

/** A picture drawn by pulse's core. Only the core's own SVG goes through here. */
export function picture(svg: string, className: string): HTMLElement {
  const holder = el('div', { class: className });
  holder.innerHTML = svg;
  return holder;
}

/** A message split into plain text and `code` spans, as pulse writes its messages. */
export function spans(message: string): { code: boolean; text: string }[] {
  const parts = message.split('`');
  if (parts.length % 2 === 0) return [{ code: false, text: message }];
  return parts.map((text, i) => ({ code: i % 2 === 1, text })).filter((part) => part.text !== '');
}

/** A message as page content, with its `code` spans set as code. */
export function prose(message: string): Node[] {
  return spans(message).map((part) => (part.code ? el('code', {}, part.text) : document.createTextNode(part.text)));
}

/** The focus within `element` while it is off the page, so that coming back returns it to what led away. */
export class HeldFocus {
  private held: Element | null = null;

  constructor(private readonly element: HTMLElement) {}

  take(): void {
    this.held = this.element.contains(document.activeElement) ? document.activeElement : null;
  }

  giveBack(): void {
    if (this.held instanceof HTMLElement) this.held.focus({ preventScroll: true });
  }
}
