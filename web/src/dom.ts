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
