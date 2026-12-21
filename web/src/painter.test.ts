import { describe, expect, it } from 'vitest';
import { developed, dotColor, paintDot, paintStrokes, sceneSquare } from './painter';
import type { Stroke } from './types';

/** A 2D context that writes down what is drawn. */
function recorder(width: number, height: number) {
  const calls: unknown[][] = [];
  const context = {
    canvas: { width, height },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    setTransform: (...args: number[]) => void calls.push(['setTransform', ...args]),
    fillRect: (...args: number[]) => void calls.push(['fillRect', context.fillStyle, ...args]),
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
const BAND: Stroke = { d: '', width: 0, alpha: 0.2, fill: null, band: [0.3, 0.46] };

describe('the painter', () => {
  it('paints the paper, then each stroke as a path in the scene’s square, in the ink', () => {
    // #given
    const { calls, context } = recorder(1000, 800);
    const square = sceneSquare(1000, 800);
    // #when
    paintStrokes(context, [LINE, DOT], { ink: '#c8a87a', paper: '#12161D', develop: null }, (d) => `path:${d}`);
    // #then
    expect(calls).toEqual([
      ['setTransform', 1, 0, 0, 1, 0, 0],
      ['fillRect', '#12161D', 0, 0, 1000, 800],
      ['setTransform', square.side, 0, 0, square.side, square.x, square.y],
      ['stroke', 'path:M0.1 0.1L0.9 0.9', '#c8a87a', 0.01, 0.8],
      ['fill', 'path:M0.5 0.5Z', 'nonzero', '#c8a87a', 0.5],
      ['setTransform', 1, 0, 0, 1, 0, 0],
    ]);
  });

  it('glows a band between its rings as the CLI draws it, strongest midway and clear at both edges', () => {
    // #given
    const { calls, context } = recorder(1000, 800);
    // #when
    paintStrokes(context, [BAND], { ink: '#c8a87a', paper: '#12161D', develop: null }, (d) => `path:${d}`);
    // #then
    const [, , , ...painted] = calls;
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

  it('fits the scene in a square centred above the captions', () => {
    // #given
    const screens = [sceneSquare(1000, 800), sceneSquare(400, 900)];
    // #when
    const shapes = screens.map(({ x, y, side }) => [Math.round(x), Math.round(y), Math.round(side)]);
    // #then
    expect(shapes).toEqual([
      [213, 25, 574],
      [20, 171, 360],
    ]);
  });

  it('glows Darkroom’s dot from rest to its peak with each beat, as the CLI does', () => {
    // #given
    const { calls, context } = recorder(1000, 800);
    // #when
    const colors = [dotColor(0), dotColor(0.5), dotColor(1), dotColor(2)];
    paintDot(context, 1, sceneSquare(1000, 800));
    // #then
    expect(colors).toEqual(['#3a332c', '#827564', '#c9b79c', '#c9b79c']);
    expect(calls).toEqual([
      ['beginPath'],
      ['arc', 500, 312, 6.889, 0, Number((Math.PI * 2).toFixed(3))],
      ['fill', undefined, undefined, '#c9b79c', 1],
    ]);
  });
});
