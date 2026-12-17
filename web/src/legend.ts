import type { Legend } from './types';

export const LEGEND_FONT_SIZE = 0.026;
export const LEGEND_FONT = "'Cormorant Garamond', Georgia, serif";

/**
 * The note as it fits on the legend circle: whole if it fits, otherwise cut at
 * the last whole character that leaves room for an ellipsis.
 */
export function fitLegend(note: string, room: number, measure: (text: string) => number): string {
  if (measure(note) <= room) return note;
  const chars = Array.from(note);
  const cut = (count: number) => `${chars.slice(0, count).join('').trimEnd()}…`;
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (measure(cut(mid)) <= room) low = mid;
    else high = mid - 1;
  }
  return low === 0 ? '' : cut(low);
}

/** The circle the legend runs along, clockwise from `start` through `sweep`. */
export function legendPath(legend: Legend): string {
  const point = (angle: number) =>
    `${(0.5 + legend.radius * Math.cos(angle)).toFixed(4)} ${(0.5 + legend.radius * Math.sin(angle)).toFixed(4)}`;
  const arc = (angle: number) => `A${legend.radius} ${legend.radius} 0 0 1 ${point(angle)}`;
  const middle = legend.start + legend.sweep / 2;
  return `M${point(legend.start)} ${arc(middle)} ${arc(legend.start + legend.sweep)}`;
}
