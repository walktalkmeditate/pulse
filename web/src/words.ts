import { canvas, png, svgImage } from './downloads';
import { LEGEND_FONT, LEGEND_FONT_SIZE } from './legend';
import type { Legend } from './types';

const WIDTH = 2048;
const HEIGHT = 2560;
// The page's seal SVG spans -0.06 to 1.06 of the seal's unit square.
const VIEW_START = -0.06;
const VIEW_SIZE = 1.12;
const NOTE_LINES = 4;

export interface Words {
  seal: string;
  legend: Legend;
  legendText: string;
  meta: string;
  note: string;
  paper: string;
  ink: string;
  text: string;
}

/** The cover as a picture: the seal with its legend, then the meta line and the note. */
export async function wordsPng(words: Words): Promise<Blob> {
  const context = canvas(WIDTH, HEIGHT, words.paper);
  context.drawImage(await svgImage(words.seal, WIDTH), 0, 0, WIDTH, WIDTH);
  const scale = WIDTH / VIEW_SIZE;
  const center = (0.5 - VIEW_START) * scale;
  drawLegend(context, words, center, words.legend.radius * scale, LEGEND_FONT_SIZE * scale);

  context.globalAlpha = 1;
  context.fillStyle = words.text;
  context.textAlign = 'center';
  context.font = '700 30px Lato, sans-serif';
  context.letterSpacing = '4px';
  context.fillText(words.meta.toUpperCase(), WIDTH / 2, WIDTH + 70);
  context.letterSpacing = '0px';
  context.font = `italic 64px ${LEGEND_FONT}`;
  wrapLines(words.note, WIDTH - 320, (text) => context.measureText(text).width).forEach((line, i) => {
    context.fillText(line, WIDTH / 2, WIDTH + 170 + i * 82);
  });
  return png(context);
}

function drawLegend(
  context: CanvasRenderingContext2D,
  words: Words,
  center: number,
  radius: number,
  size: number,
): void {
  context.fillStyle = words.ink;
  context.globalAlpha = 0.85;
  context.font = `italic ${size}px ${LEGEND_FONT}`;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  let angle = words.legend.start;
  for (const char of Array.from(words.legendText)) {
    const width = context.measureText(char).width;
    const middle = angle + width / 2 / radius;
    context.save();
    context.translate(center + radius * Math.cos(middle), center + radius * Math.sin(middle));
    context.rotate(middle + Math.PI / 2);
    context.fillText(char, 0, 0);
    context.restore();
    angle += width / radius;
  }
}

/**
 * The note in lines no wider than `width`: broken at spaces, and inside a
 * word too wide for a line (a note written without spaces, or a long link)
 * at character boundaries. A note longer than `maxLines` ends with an ellipsis
 * that fits.
 */
export function wrapLines(
  text: string,
  width: number,
  measure: (text: string) => number,
  maxLines = NOTE_LINES,
): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next) <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const char of graphemes(word)) {
      if (line && measure(line + char) > width) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  const last = graphemes(kept[maxLines - 1] ?? '');
  while (last.length > 0 && measure(`${last.join('').trimEnd()}…`) > width) last.pop();
  kept[maxLines - 1] = `${last.join('').trimEnd()}…`;
  return kept;
}

function graphemes(text: string): string[] {
  return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (part) => part.segment);
}
