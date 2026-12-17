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
  wrap(context, words.note, WIDTH - 320).forEach((line, i) => {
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

function wrap(context: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && context.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= NOTE_LINES) return lines;
  const kept = lines.slice(0, NOTE_LINES);
  kept[NOTE_LINES - 1] = `${kept[NOTE_LINES - 1]}…`;
  return kept;
}
