import type { Season } from '../season';
import type { Theme } from '../theme';
import { clamp, type Frame, project, tilt, type View } from './camera';
import { rgba, type Tone } from './looks';
import { seeded } from './seeded';

const CEILING = 2.6;
const WIDTH = 7;
const RING_SECS = 1.4;
const COUNTS: Record<Season, number> = { winter: 46, spring: 22, summer: 16, autumn: 16 };
const TONES: Record<Season, Record<Theme, Tone[]>> = {
  winter: { dark: [[246, 246, 252]], light: [[130, 142, 162]] },
  spring: { dark: [[232, 176, 188]], light: [[214, 140, 160]] },
  summer: { dark: [[214, 236, 120]], light: [[196, 160, 80]] },
  autumn: {
    dark: [[184, 101, 63], [201, 138, 62], [158, 90, 58], [209, 160, 90]],
    light: [[184, 101, 63], [201, 138, 62], [158, 90, 58], [209, 160, 90]],
  },
};

interface Piece {
  x: number;
  y: number;
  z: number;
  speed: number;
  sway: number;
  size: number;
  hue: number;
  /** When it touched the water, while its ring spreads. */
  landedAt: number | null;
}

/** Snow, petals, fireflies or leaves over the lake; what lands leaves a small ring. */
export class Falling {
  readonly pieces: Piece[];
  private readonly random: () => number;

  constructor(private readonly season: Season) {
    this.random = seeded(`falling-${season}`);
    this.pieces = Array.from({ length: COUNTS[season] }, (_, i) => ({
      x: (this.random() - 0.5) * WIDTH,
      z: 1.6 - this.random() * 6.5,
      y: this.random() * CEILING,
      speed: 0.12 + this.random() * 0.14,
      sway: this.random() * Math.PI * 2,
      size: 0.006 + this.random() ** 2 * 0.011,
      hue: i,
      landedAt: null,
    }));
  }

  step(dt: number, now: number): void {
    for (const piece of this.pieces) {
      if (this.season === 'summer') {
        piece.y = 0.25 + 0.2 * Math.sin(now * 0.3 + piece.sway) + piece.speed;
      } else if (piece.landedAt === null) {
        piece.y = Math.max(0, piece.y - piece.speed * dt * (this.season === 'winter' ? 1 : 1.4));
        if (piece.y === 0) piece.landedAt = now;
      } else if (now - piece.landedAt >= RING_SECS) {
        piece.landedAt = null;
        piece.y = CEILING;
        piece.x = (this.random() - 0.5) * WIDTH;
      }
    }
  }

  draw(pen: CanvasRenderingContext2D, view: View, frame: Frame, theme: Theme, now: number, alpha: number): void {
    const { sin } = tilt(view);
    const tones = TONES[this.season][theme];
    for (const piece of this.pieces) {
      const tone = tones[piece.hue % tones.length]!;
      const at = project(view, frame, piece.x + Math.sin(now * 0.5 + piece.sway) * 0.16, piece.y, piece.z);
      if (at.depth < 0.35) continue;
      const scale = frame.focal / at.depth;
      pen.beginPath();
      if (piece.landedAt !== null) {
        const spread = clamp((now - piece.landedAt) / RING_SECS, 0, 1);
        const reach = 0.09 * spread * scale;
        pen.lineWidth = 1;
        pen.strokeStyle = rgba(tone, 0.3 * (1 - spread) * alpha);
        pen.ellipse(at.x, at.y, reach, Math.max(0.4, reach * sin), 0, 0, Math.PI * 2);
        pen.stroke();
        continue;
      }
      const size = Math.min(7, piece.size * scale);
      const seen = clamp((CEILING - piece.y) * 3, 0, 1) * clamp((at.depth - 0.35) * 1.2, 0, 1);
      const glow = this.season === 'summer' ? (0.5 + 0.5 * Math.sin(now * 0.9 + piece.sway * 3)) ** 3 : 1;
      pen.fillStyle = rgba(tone, 0.75 * seen * glow * alpha);
      if (this.season === 'winter') pen.arc(at.x, at.y, size * 0.8, 0, Math.PI * 2);
      else if (this.season === 'summer') pen.arc(at.x, at.y, Math.max(1.2, size * 0.6), 0, Math.PI * 2);
      else {
        const turned = 0.4 + 0.6 * Math.abs(Math.sin(now * 0.8 + piece.sway));
        pen.ellipse(at.x, at.y, size * 1.3, size * 0.6 * turned, now * 0.4 + piece.sway, 0, Math.PI * 2);
      }
      pen.fill();
    }
  }
}
