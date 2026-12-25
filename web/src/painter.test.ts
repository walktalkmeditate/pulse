import { describe, expect, it } from 'vitest';
import { developed, dotColor, paintDot, paintStrokes, type Placed } from './painter';
import type { Stroke } from './types';

/** A 2D context that writes down what is drawn. */
function recorder() {
  const calls: unknown[][] = [];
  const context = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    save: () => void calls.push(['save']),
    restore: () => void calls.push(['restore']),
    transform: (...args: number[]) => void calls.push(['transform', ...args]),
    stroke: (path: unknown) =>
      void calls.push(['stroke', path, context.strokeStyle, context.lineWidth, Number(context.globalAlpha.toFixed(3))]),
    fill: (path: unknown, rule?: string) =>
      void calls.push(['fill', path, rule, context.fillStyle, Number(context.globalAlpha.toFixed(3))]),
    beginPath: () => void calls.push(['beginPath']),
    arc: (...args: number[]) => void calls.push(['arc', ...args.map((n) => Number(n.toFixed(3)))]),
    createRadialGradient: (...args: number[]) => {
      const gradient = { args, stops: new Map<number, string>(), addColorStop: (t: number, color: string) => gradient.stops.set(t, color) };
      return gradient;
    },
  };
  return { calls, context: context as unknown as CanvasRenderingContext2D };
}

const LINE: Stroke = { d: 'M0.1 0.1L0.9 0.9', width: 0.01, alpha: 0.8, fill: null, band: null };
const DOT: Stroke = { d: 'M0.5 0.5Z', width: 0, alpha: 0.5, fill: 'nonzero', band: null };
const PLACED: Placed = { x: 500, y: 400, side: 600, tilt: 0.5 };
const LOOK = { ink: '#c8a87a', develop: null, strength: 1 };
const BAND: Stroke = { d: '', width: 0, alpha: 0.2, fill: null, band: [0.3, 0.46] };

describe('the painter', () => {
  it('paints each stroke as a path around the middle of its place, in the ink, narrowed by the tilt', () => {
    // #given
    const { calls, context } = recorder();
    // #when
    paintStrokes(context, [LINE, DOT], LOOK, PLACED, (d) => `path:${d}`);
    // #then
    expect(calls).toEqual([
      ['save'],
      ['transform', 600, 0, 0, 300, 200, 250],
      ['stroke', 'path:M0.1 0.1L0.9 0.9', '#c8a87a', 0.01, 0.8],
      ['fill', 'path:M0.5 0.5Z', 'nonzero', '#c8a87a', 0.5],
      ['restore'],
    ]);
  });

  it('paints everything fainter as it is let go', () => {
    // #given
    const { calls, context } = recorder();
    // #when
    paintStrokes(context, [LINE], { ...LOOK, strength: 0.5 }, PLACED, (d) => `path:${d}`);
    // #then
    expect(calls[2]).toEqual(['stroke', 'path:M0.1 0.1L0.9 0.9', '#c8a87a', 0.01, 0.4]);
  });

  it('glows a band between its rings as the CLI draws it, strongest midway and clear at both edges', () => {
    // #given
    const { calls, context } = recorder();
    // #when
    paintStrokes(context, [BAND], LOOK, PLACED, (d) => `path:${d}`);
    // #then
    const [, , ...painted] = calls;
    const gradient = (painted[2]?.[3] ?? {}) as { args: number[]; stops: Map<number, string> };
    expect(painted.slice(0, 2)).toEqual([['beginPath'], ['arc', 0.5, 0.5, 0.46, 0, 6.283]]);
    expect([painted[2]?.[4], gradient.args]).toEqual([0.2, [0.5, 0.5, 0.3, 0.5, 0.5, 0.46]]);
    expect([0, 0.25, 0.5, 1].map((t) => gradient.stops.get(t))).toEqual([
      'rgba(200, 168, 122, 0)',
      'rgba(200, 168, 122, 0.5)',
      'rgba(200, 168, 122, 1)',
      'rgba(200, 168, 122, 0)',
    ]);
  });

  it('develops a print as the CLI does, its strongest marks first', () => {
    // #given
    const moments = [0, 0.25, 0.5, 1];
    // #when
    const strong = moments.map((t) => Number(developed(1, t).toFixed(3)));
    const faint = moments.map((t) => Number(developed(0.2, t).toFixed(3)));
    // #then
    expect([strong, faint]).toEqual([
      [0, 0.667, 1, 1],
      [0, 0, 0, 0.2],
    ]);
  });

  it('glows Darkroom’s dot from rest to its peak with each beat, as the CLI does', () => {
    // #given
    const { calls, context } = recorder();
    // #when
    const colors = [dotColor(0), dotColor(0.5), dotColor(1), dotColor(2)];
    paintDot(context, 1, 1, PLACED);
    // #then
    expect(colors).toEqual(['#3a332c', '#827564', '#c9b79c', '#c9b79c']);
    expect(calls).toEqual([
      ['beginPath'],
      ['arc', 500, 400, 7.2, 0, Number((Math.PI * 2).toFixed(3))],
      ['fill', undefined, undefined, '#c9b79c', 1],
    ]);
  });
});
