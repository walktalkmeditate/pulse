import { el, picture } from './dom';
import { breathLine, breathNear, heartAt, heartLine, locate, type Moment, timeText } from './moment';
import { dragStretch, ringOf, ringStretch, type Stretch, stretchLabels, timeAt } from './stretch';
import type { Cloud, Opened, Picture, Reading, RingSpan, Scale } from './types';

const SVG = 'http://www.w3.org/2000/svg';
const BRAID_SECS_PER_SCREEN = 90;
const BRAID_TICK_SECS = 15;
const SCROLL_TICK_STEPS = [300, 600, 900, 1200, 1800, 3600];
const MAX_SCROLL_TICKS = 8;
const DRAG_PX = 4;
const MINUTE_WORDS: Record<number, string> = { 5: 'five', 10: 'ten', 20: 'twenty', 40: 'forty' };

/** A ring's length in minutes, in words where the ring sentence and the key can say it: "five", "ten"… */
export function ringMinutes(ringSecs: number): string {
  return MINUTE_WORDS[ringSecs / 60] ?? String(ringSecs / 60);
}

export const SENTENCES = {
  stretches: (ringSecs: number) => `Each ring is ${ringMinutes(ringSecs)} minutes of the sit; choose one to look closer.`,
  inkScroll: (settled: boolean, breathed: boolean) =>
    `Your heart rate across the whole sit${breathed ? ', with your breath beneath it' : ''}${settled ? '; the red mark is where you settled' : ''}.`,
  braid: 'Each dash is an inhale and the gap after it the exhale; the thread is your heart, and bold dashes are in step.',
  noBreath: 'No breath was recorded here, so only your heart is drawn.',
  cloud:
    "Each dot is one heartbeat's interval against the next; the wider the cloud, the more your heart's rhythm changed from beat to beat.",
};

/** The pictures pulse's core draws for one sit, in the page's current theme. */
export interface CloselyDraw {
  inkScroll(): Picture;
  braid(stretch: Stretch): Picture;
  cloud(stretch: Stretch): Cloud;
}

export interface Closely {
  draw: CloselyDraw;
  /** The stretch chosen before the page was last drawn, if any. */
  stretch: Stretch | null;
  chose(stretch: Stretch): void;
}

/**
 * Makes the cover the way in and builds what lies below it: a ring or a drag
 * chooses the stretch the braid and the cloud look at.
 */
export function readClosely(
  opened: Opened,
  cover: HTMLElement,
  closely: Closely,
): { coverLine: HTMLElement; section: HTMLElement } {
  const { reading, rings } = opened;
  const duration = reading.duration;
  let stretch = closely.stretch ?? ringStretch(rings[0]!, duration);
  const coverLine = el('p', { class: 'picture-line cover-line' });
  const updates: ((s: Stretch) => void)[] = [];
  const choose = (next: Stretch) => {
    stretch = next;
    closely.chose(next);
    for (const update of updates) update(next);
  };

  const coverSvg = cover.querySelector('svg');
  if (coverSvg) updates.push(markRing(coverSvg, rings, duration));
  if (coverSvg) {
    const lineAt = (moment: Moment) => momentLine(reading, rings[moment.ring]!, moment.at);
    const momentOf = (event: MouseEvent) => {
      const point = pointIn(coverSvg, event);
      return point && locate(point, rings, opened.seal.startAngle);
    };
    coverSvg.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch') return;
      const moment = momentOf(event);
      coverLine.textContent = moment ? lineAt(moment) : '';
    });
    coverSvg.addEventListener('pointerleave', (event) => {
      if (event.pointerType !== 'touch') coverLine.textContent = '';
    });
    coverSvg.addEventListener('click', (event) => {
      const moment = momentOf(event);
      if (!moment) return;
      coverLine.textContent = lineAt(moment);
      choose(ringStretch(rings[moment.ring]!, duration));
    });
  }

  const section = el(
    'section',
    { class: 'closely' },
    stretchButtons(rings, reading, choose, updates),
    inkScroll(closely.draw, reading, rings, choose, updates),
    braid(closely.draw, reading, updates),
    cloud(closely.draw, updates),
  );
  for (const update of updates) update(stretch);
  return { coverLine, section };
}

/** What a moment on the cover reads as; nothing past the end of the sit, where the ring is empty. */
function momentLine(reading: Reading, ring: RingSpan, at: number): string {
  if (at > reading.duration) return '';
  if (reading.breaths.length > 0) {
    const breath = breathNear(reading.breaths, ring, at);
    return breath ? breathLine(breath) : '';
  }
  const bpm = heartAt(reading.heart, at);
  return bpm === null ? timeText(at) : heartLine(at, bpm);
}

/** A pale band on the cover under the chosen ring, when the stretch is a ring. */
function markRing(svg: SVGSVGElement, rings: RingSpan[], duration: number): (s: Stretch) => void {
  const band = document.createElementNS(SVG, 'circle');
  band.setAttribute('class', 'chosen-ring');
  band.setAttribute('cx', '0.5');
  band.setAttribute('cy', '0.5');
  band.setAttribute('fill', 'none');
  band.setAttribute('stroke', inkOf(svg, 'g[stroke]', 'stroke'));
  band.setAttribute('stroke-opacity', '0.05');
  svg.prepend(band);
  return (stretch) => {
    const ring = rings.find((r) => sameStretch(ringStretch(r, duration), stretch));
    band.style.display = ring ? '' : 'none';
    if (ring) {
      band.setAttribute('r', String(ring.radius));
      band.setAttribute('stroke-width', String(2 * ring.reach));
    }
  };
}

function stretchButtons(
  rings: RingSpan[],
  reading: Reading,
  choose: (s: Stretch) => void,
  updates: ((s: Stretch) => void)[],
): HTMLElement {
  const labels = stretchLabels(rings, reading.duration);
  const buttons = rings.map((ring, i) => {
    const button = el('button', { class: 'link stretch', type: 'button', 'aria-pressed': 'false' }, labels[i]!);
    button.addEventListener('click', () => choose(ringStretch(ring, reading.duration)));
    return button;
  });
  updates.push((stretch) =>
    buttons.forEach((button, i) =>
      button.setAttribute('aria-pressed', String(sameStretch(ringStretch(rings[i]!, reading.duration), stretch))),
    ),
  );
  return el(
    'div',
    { class: 'stretches' },
    el('p', { class: 'sentence' }, SENTENCES.stretches(reading.ringSecs)),
    el('p', { class: 'stretch-buttons' }, ...buttons, el('span', { class: 'unit' }, 'min')),
  );
}

function inkScroll(
  draw: CloselyDraw,
  reading: Reading,
  rings: RingSpan[],
  choose: (s: Stretch) => void,
  updates: ((s: Stretch) => void)[],
): HTMLElement {
  const sentence = el('p', { class: 'sentence' }, SENTENCES.inkScroll(reading.settling !== null, reading.breath.length > 0));
  const line = el('p', { class: 'picture-line' });
  const holder = el('div', { class: 'ink-scroll' });
  const drawn = attempt(() => draw.inkScroll(), holder);
  if (!drawn) return el('div', { class: 'closely-part' }, sentence, holder);
  holder.append(picture(drawn.svg, 'ink-scroll-picture'));
  const svg = holder.querySelector('svg');
  if (!svg) return el('div', { class: 'closely-part' }, sentence, holder);
  const { scale } = drawn;
  const width = viewBox(svg)[2];
  const showBand = chosenBand(svg, scale);
  updates.push(showBand);
  holder.append(ticks(scale, width, scrollTickSecs(reading.duration), (t) => `${Math.round(t / 60)} min`));
  const atPointer = (event: MouseEvent) => {
    const point = pointIn(svg, event);
    return point && timeAt(scale, point.x);
  };
  let pressed: { clientX: number; at: number } | null = null;
  let current: Stretch | null = null;
  updates.push((s) => (current = s));
  svg.addEventListener('pointerdown', (event) => {
    const at = atPointer(event);
    if (at === null) return;
    pressed = { clientX: event.clientX, at };
    if (event.isTrusted) svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener('pointermove', (event) => {
    const at = atPointer(event);
    if (at === null) return;
    const bpm = heartAt(reading.heart, at);
    line.textContent = bpm === null ? timeText(at) : heartLine(at, bpm);
    if (pressed && Math.abs(event.clientX - pressed.clientX) > DRAG_PX) {
      showBand(dragStretch(pressed.at, at, reading.duration));
    }
  });
  svg.addEventListener('pointerup', (event) => {
    const at = atPointer(event);
    const start = pressed;
    pressed = null;
    if (!start || at === null) return;
    const dragged = Math.abs(event.clientX - start.clientX) > DRAG_PX;
    choose(
      dragged
        ? dragStretch(start.at, at, reading.duration)
        : ringStretch(rings[ringOf(rings, at)]!, reading.duration),
    );
  });
  svg.addEventListener('pointercancel', () => {
    pressed = null;
    if (current) showBand(current);
  });
  svg.addEventListener('pointerleave', () => (line.textContent = ''));
  return el('div', { class: 'closely-part' }, sentence, holder, line);
}

/** The shaded stretch on the ink scroll: 5% ink, its edges at 35%. */
function chosenBand(svg: SVGSVGElement, scale: Scale): (s: Stretch) => void {
  const ink = inkOf(svg, '.heart', 'fill');
  const height = viewBox(svg)[3];
  const group = document.createElementNS(SVG, 'g');
  group.setAttribute('class', 'chosen');
  const rect = document.createElementNS(SVG, 'rect');
  rect.setAttribute('y', '4');
  rect.setAttribute('height', String(height - 8));
  rect.setAttribute('fill', ink);
  rect.setAttribute('fill-opacity', '0.05');
  const edges = [0, 1].map(() => {
    const edge = document.createElementNS(SVG, 'line');
    edge.setAttribute('y1', '4');
    edge.setAttribute('y2', String(height - 4));
    edge.setAttribute('stroke', ink);
    edge.setAttribute('stroke-opacity', '0.35');
    edge.setAttribute('stroke-width', '1');
    return edge;
  });
  group.append(rect, ...edges);
  svg.prepend(group);
  return (stretch) => {
    const left = scaleX(scale, stretch.from);
    const right = scaleX(scale, stretch.to);
    rect.setAttribute('x', left.toFixed(1));
    rect.setAttribute('width', (right - left).toFixed(1));
    edges.forEach((edge, i) => {
      const x = (i === 0 ? left : right).toFixed(1);
      edge.setAttribute('x1', x);
      edge.setAttribute('x2', x);
    });
  };
}

function braid(draw: CloselyDraw, reading: Reading, updates: ((s: Stretch) => void)[]): HTMLElement {
  const sentence = el('p', { class: 'sentence braid-sentence' });
  const line = el('p', { class: 'picture-line' });
  const inner = el('div', { class: 'braid-inner' });
  const holder = el('div', { class: 'braid' }, inner);
  updates.push((stretch) => {
    const breathed = reading.breaths.some((b) => b.start < stretch.to && b.start + b.inhale > stretch.from);
    sentence.textContent = breathed ? SENTENCES.braid : SENTENCES.noBreath;
    line.textContent = '';
    inner.replaceChildren();
    inner.style.width = `${((stretch.to - stretch.from) / BRAID_SECS_PER_SCREEN) * 100}%`;
    holder.scrollLeft = 0;
    const drawn = attempt(() => draw.braid(stretch), inner);
    if (!drawn) return;
    inner.append(picture(drawn.svg, 'braid-picture'));
    const svg = inner.querySelector('svg');
    if (!svg) return;
    inner.append(ticks(drawn.scale, viewBox(svg)[2], BRAID_TICK_SECS, timeText));
    const span: RingSpan = { radius: 0, reach: 0, from: stretch.from, to: stretch.to };
    svg.addEventListener('pointermove', (event) => {
      const point = pointIn(svg, event);
      const breath = point && breathNear(reading.breaths, span, timeAt(drawn.scale, point.x));
      line.textContent = breath ? breathLine(breath) : '';
    });
    svg.addEventListener('pointerleave', () => (line.textContent = ''));
  });
  return el('div', { class: 'closely-part' }, sentence, holder, line);
}

function cloud(draw: CloselyDraw, updates: ((s: Stretch) => void)[]): HTMLElement {
  const holder = el('div', { class: 'cloud' });
  const range = el('p', { class: 'cloud-range' });
  updates.push((stretch) => {
    holder.replaceChildren();
    range.textContent = '';
    const drawn = attempt(() => draw.cloud(stretch), holder);
    if (!drawn) return;
    holder.append(picture(drawn.svg, 'cloud-picture'));
    if (drawn.range) {
      range.textContent = `${Math.round(drawn.range[0])}–${Math.round(drawn.range[1])} ms on both axes`;
    }
  });
  return el(
    'div',
    { class: 'closely-part cloud-part' },
    el('div', { class: 'cloud-square' }, holder, range),
    el('p', { class: 'sentence' }, SENTENCES.cloud),
  );
}

/** Minute marks for the ink scroll: the closest spacing that leaves at most eight. */
function scrollTickSecs(duration: number): number {
  return (
    SCROLL_TICK_STEPS.find((step) => Math.floor(duration / step) + 1 <= MAX_SCROLL_TICKS) ??
    SCROLL_TICK_STEPS[SCROLL_TICK_STEPS.length - 1]!
  );
}

/** Time labels under a picture, every `every` seconds of its scale. */
function ticks(scale: Scale, width: number, every: number, label: (t: number) => string): HTMLElement {
  const row = el('div', { class: 'ticks' });
  for (let t = Math.ceil(scale.from / every) * every; t <= scale.to; t += every) {
    const at = (scaleX(scale, t) / width) * 100;
    const tick = el('span', { class: at < 1 ? 'first' : at > 99 ? 'last' : '' }, label(t));
    tick.style.left = `${at}%`;
    row.append(tick);
  }
  return row;
}

/** Runs `make`; if it throws, says why in `place` instead. */
function attempt<T>(make: () => T, place: HTMLElement): T | null {
  try {
    return make();
  } catch (err) {
    place.append(el('p', { class: 'notice small' }, err instanceof Error ? err.message : String(err)));
    return null;
  }
}

function scaleX(scale: Scale, t: number): number {
  return scale.left + ((t - scale.from) / (scale.to - scale.from)) * (scale.right - scale.left);
}

function sameStretch(a: Stretch, b: Stretch): boolean {
  return Math.abs(a.from - b.from) < 1e-6 && Math.abs(a.to - b.to) < 1e-6;
}

function viewBox(svg: SVGSVGElement): [number, number, number, number] {
  const values = (svg.getAttribute('viewBox') ?? '0 0 1 1').trim().split(/[\s,]+/).map(Number);
  return [values[0] ?? 0, values[1] ?? 0, values[2] ?? 1, values[3] ?? 1];
}

/** Where a pointer is in the picture's own viewBox units. */
function pointIn(svg: SVGSVGElement, event: MouseEvent): { x: number; y: number } | null {
  const rect = svg.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  const [x, y, width, height] = viewBox(svg);
  return {
    x: x + ((event.clientX - rect.left) / rect.width) * width,
    y: y + ((event.clientY - rect.top) / rect.height) * height,
  };
}

/** The ink a picture is drawn in, read from the element that carries it. */
function inkOf(svg: SVGSVGElement, selector: string, attribute: string): string {
  return svg.querySelector(selector)?.getAttribute(attribute) ?? 'currentColor';
}
