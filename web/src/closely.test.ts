// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { type Closely, readClosely, SENTENCES } from './closely';
import { picture } from './dom';
import type { Stretch } from './stretch';
import type { Breath, Opened, Reading } from './types';

const COVER = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.06 -0.06 1.12 1.12"><g stroke="#123456"></g></svg>';

function breaths(): Breath[] {
  const out: Breath[] = [];
  for (let t = 2; t < 600; t += 8) out.push({ start: t, inhale: 3.4, exhale: 4.6, inStep: t > 100 });
  return out;
}

function opened(reading: Partial<Reading> = {}): Opened {
  return {
    summary: { startedAt: '2026-12-17T06:40:00+09:00', practice: 'zazen', durationSecs: 600 },
    seal: { practice: 'zazen', startAngle: -Math.PI / 2, caption: { note: null } },
    rings: [
      { radius: 0.392, reach: 0.0215, from: 0, to: 300 },
      { radius: 0.349, reach: 0.0215, from: 300, to: 600 },
    ],
    reading: {
      duration: 600,
      ringSecs: 300,
      heart: Array.from({ length: 600 }, (_, t) => [t, 60 + (t % 7)]),
      breath: [
        [1, 0.5],
        [2, -0.4],
      ],
      breaths: breaths(),
      settling: 337,
      ...reading,
    },
  } as unknown as Opened;
}

interface Drawn {
  braids: Stretch[];
  clouds: Stretch[];
  chosen: Stretch[];
}

function closely(drawn: Drawn, stretch: Stretch | null = null, failBraid = false): Closely {
  return {
    draw: {
      inkScroll: () => ({
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 200"><g class="settled" stroke="#c8372d"></g><path class="heart" fill="#3e7f78"/></svg>',
        scale: { from: 0, to: 600, left: 10, right: 990 },
      }),
      braid: (s) => {
        drawn.braids.push(s);
        if (failBraid) throw new Error('the braid could not be drawn');
        const width = (s.to - s.from) * 10;
        return {
          svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 200"></svg>`,
          scale: { from: s.from, to: s.to, left: 0, right: width },
        };
      },
      cloud: (s) => {
        drawn.clouds.push(s);
        return { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>', range: [780.4, 1180.6] };
      },
    },
    stretch,
    chose: (s) => void drawn.chosen.push(s),
  };
}

function build(open: Opened, c: Closely) {
  const cover = picture(COVER, 'cover');
  const page = readClosely(open, cover, c);
  document.body.replaceChildren(cover, page.coverLine, page.section);
  return { cover, ...page };
}

function sized(svg: SVGSVGElement, width: number, height: number): SVGSVGElement {
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0 }) as DOMRect;
  return svg;
}

function pointer(type: string, clientX: number, clientY = 10): Event {
  return new PointerEvent(type, { clientX, clientY, bubbles: true, pointerType: 'mouse' });
}

/** Where a point of the seal's unit square lands on a 112 px cover. */
function onCover(radius: number, angle: number): [number, number] {
  const x = 0.5 + radius * Math.cos(angle);
  const y = 0.5 + radius * Math.sin(angle);
  return [((x + 0.06) / 1.12) * 112, ((y + 0.06) / 1.12) * 112];
}

const fresh = (): Drawn => ({ braids: [], clouds: [], chosen: [] });

describe('reading a sit closely', () => {
  it('opens on the first ring', () => {
    // #given
    const drawn = fresh();
    // #when
    const { section } = build(opened(), closely(drawn));
    // #then
    expect(drawn.braids).toEqual([{ from: 0, to: 300 }]);
    expect(drawn.clouds).toEqual([{ from: 0, to: 300 }]);
    const pressed = [...section.querySelectorAll('button.stretch')].map((b) => b.getAttribute('aria-pressed'));
    expect(pressed).toEqual(['true', 'false']);
  });

  it('looks closer at the ring a stretch button names', () => {
    // #given
    const drawn = fresh();
    const { section } = build(opened(), closely(drawn));
    // #when
    section.querySelectorAll<HTMLButtonElement>('button.stretch')[1]!.click();
    // #then
    expect(drawn.braids.at(-1)).toEqual({ from: 300, to: 600 });
    expect(drawn.clouds.at(-1)).toEqual({ from: 300, to: 600 });
    expect(drawn.chosen).toEqual([{ from: 300, to: 600 }]);
    expect(section.querySelectorAll('button.stretch')[1]!.getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the stretch chosen before the page was drawn again', () => {
    // #given
    const drawn = fresh();
    // #when
    const { section } = build(opened(), closely(drawn, { from: 120, to: 240 }));
    // #then
    expect(drawn.braids).toEqual([{ from: 120, to: 240 }]);
    expect(section.querySelector('button.stretch[aria-pressed="true"]')).toBeNull();
  });

  it('chooses a ring clicked on the cover, marks it, and reads the breath there', () => {
    // #given
    const drawn = fresh();
    const { cover, coverLine } = build(opened(), closely(drawn));
    const svg = sized(cover.querySelector('svg')!, 112, 112);
    const [x, y] = onCover(0.349, 0);
    // #when
    svg.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true }));
    // #then
    expect(drawn.braids.at(-1)).toEqual({ from: 300, to: 600 });
    expect(svg.querySelector('.chosen-ring')?.getAttribute('r')).toBe('0.349');
    expect(coverLine.textContent).toBe('6:10 · in 3.4 s · out 4.6 s · in step');
  });

  it('reads the heart under the pointer when the sit has no breath', () => {
    // #given
    const { cover, coverLine } = build(opened({ breath: [], breaths: [] }), closely(fresh()));
    const svg = sized(cover.querySelector('svg')!, 112, 112);
    const [x, y] = onCover(0.392, 0);
    // #when
    svg.dispatchEvent(pointer('pointermove', x, y));
    // #then
    expect(coverLine.textContent).toBe('1:15 · 65 bpm');
  });

  it('reads nothing on the empty arc after a heart-only sit ended', () => {
    // #given
    const { cover, coverLine } = build(opened({ duration: 500, breath: [], breaths: [] }), closely(fresh()));
    const svg = sized(cover.querySelector('svg')!, 112, 112);
    const [x, y] = onCover(0.349, -Math.PI / 2 + 0.9 * 2 * Math.PI);
    // #when
    svg.dispatchEvent(pointer('pointermove', x, y));
    // #then
    expect(coverLine.textContent).toBe('');
  });

  it('reads nothing on the empty arc after a sit with breath ended', () => {
    // #given
    const ended = opened({ duration: 500, breaths: breaths().filter((b) => b.start < 496) });
    const { cover, coverLine } = build(ended, closely(fresh()));
    const svg = sized(cover.querySelector('svg')!, 112, 112);
    const [x, y] = onCover(0.349, -Math.PI / 2 + 0.9 * 2 * Math.PI);
    // #when
    svg.dispatchEvent(pointer('pointermove', x, y));
    // #then
    expect(coverLine.textContent).toBe('');
  });

  it('chooses the stretch dragged across the ink scroll', () => {
    // #given
    const drawn = fresh();
    const { section } = build(opened(), closely(drawn));
    const svg = sized(section.querySelector<SVGSVGElement>('.ink-scroll svg')!, 1000, 200);
    // #when
    svg.dispatchEvent(pointer('pointerdown', 108));
    svg.dispatchEvent(pointer('pointermove', 304));
    svg.dispatchEvent(pointer('pointerup', 304));
    // #then
    const last = drawn.braids.at(-1)!;
    expect(last.from).toBeCloseTo(60, 6);
    expect(last.to).toBeCloseTo(180, 6);
    expect(section.querySelector('.ink-scroll .chosen rect')?.getAttribute('width')).toBe('196.0');
  });

  it('shades the chosen stretch on the ink scroll in the heart\'s ink', () => {
    // #given
    const { section } = build(opened(), closely(fresh()));
    // #when
    const band = section.querySelector('.ink-scroll .chosen rect');
    // #then
    expect(band?.getAttribute('fill')).toBe('#3e7f78');
  });

  it('puts the band back when the browser takes a drag for scrolling', () => {
    // #given
    const drawn = fresh();
    const { section } = build(opened(), closely(drawn));
    const svg = sized(section.querySelector<SVGSVGElement>('.ink-scroll svg')!, 1000, 200);
    // #when
    svg.dispatchEvent(pointer('pointerdown', 108));
    svg.dispatchEvent(pointer('pointermove', 304));
    svg.dispatchEvent(pointer('pointercancel', 304));
    svg.dispatchEvent(pointer('pointerup', 304));
    // #then
    expect(drawn.braids).toEqual([{ from: 0, to: 300 }]);
    expect(section.querySelector('.ink-scroll .chosen rect')?.getAttribute('width')).toBe('490.0');
  });

  it('chooses the ring under a click on the ink scroll', () => {
    // #given
    const drawn = fresh();
    const { section } = build(opened(), closely(drawn));
    const svg = sized(section.querySelector<SVGSVGElement>('.ink-scroll svg')!, 1000, 200);
    // #when
    svg.dispatchEvent(pointer('pointerdown', 700));
    svg.dispatchEvent(pointer('pointerup', 701));
    // #then
    expect(drawn.braids.at(-1)).toEqual({ from: 300, to: 600 });
  });

  it('keeps 90 seconds to a screen width for a stretch shorter than that', () => {
    // #given
    const short = { from: 100, to: 130 };
    // #when
    const { section } = build(opened(), closely(fresh(), short));
    // #then
    const width = parseFloat(section.querySelector<HTMLElement>('.braid-inner')!.style.width);
    expect(width).toBeCloseTo(33.33, 1);
  });

  it('says so when there was no breath in the stretch', () => {
    // #given
    const { section } = build(opened({ breaths: [] }), closely(fresh()));
    // #when
    const sentence = section.querySelector('.braid-sentence')?.textContent;
    // #then
    expect(sentence).toBe(SENTENCES.noBreath);
  });

  it('gives every picture its sentence, and the settling clause only when there is one', () => {
    // #given
    const settled = build(opened(), closely(fresh())).section.textContent ?? '';
    // #when
    const unsettled = build(opened({ settling: null }), closely(fresh())).section.textContent ?? '';
    // #then
    expect(settled).toContain(SENTENCES.inkScroll(true, true));
    expect(settled).toContain(SENTENCES.braid);
    expect(settled).toContain(SENTENCES.cloud);
    expect(settled).toContain(SENTENCES.stretches(300));
    expect(unsettled).toContain(SENTENCES.inkScroll(false, true));
    expect(SENTENCES.stretches(600)).toBe('Each ring is ten minutes of the sit; choose one to look closer.');
  });

  it('leaves the breath out of the ink scroll\'s sentence when none was recorded', () => {
    // #given
    const heartOnly = opened({ breath: [], breaths: [] });
    // #when
    const sentence = build(heartOnly, closely(fresh())).section.querySelector('.closely-part:nth-child(2) .sentence')?.textContent;
    // #then
    expect(sentence).toBe('Your heart rate across the whole sit; the red mark is where you settled.');
  });

  it('spaces the ink scroll\'s minute marks so an hours-long sit\'s never crowd', () => {
    // #given
    const long = opened({ duration: 7200, ringSecs: 600 });
    const c = closely(fresh());
    c.draw.inkScroll = () => ({
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 200"></svg>',
      scale: { from: 0, to: 7200, left: 10, right: 990 },
    });
    // #when
    const marks = (section: HTMLElement) => [...section.querySelectorAll('.ink-scroll .ticks span')].map((s) => s.textContent);
    const hours = marks(build(long, c).section);
    const minutes = marks(build(opened(), closely(fresh())).section);
    // #then
    expect(hours).toEqual(['0 min', '20 min', '40 min', '60 min', '80 min', '100 min', '120 min']);
    expect(minutes).toEqual(['0 min', '5 min', '10 min']);
  });

  it('labels the cloud with its range of intervals', () => {
    // #given
    const { section } = build(opened(), closely(fresh()));
    // #when
    const range = section.querySelector('.cloud-range')?.textContent;
    // #then
    expect(range).toBe('780–1181 ms on both axes');
  });

  it('says why a picture could not be drawn, and draws the rest', () => {
    // #given
    const drawn = fresh();
    // #when
    const { section } = build(opened(), closely(drawn, null, true));
    // #then
    expect(section.querySelector('.braid')?.textContent).toContain('the braid could not be drawn');
    expect(drawn.clouds).toEqual([{ from: 0, to: 300 }]);
  });
});
