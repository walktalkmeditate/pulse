export type Kind = 'seal' | 'words' | 'plotter' | 'hanko';

/** "pulse-2026-12-17-0640-zazen-hanko.png", from the sit's own local start. */
export function downloadName(startedAt: string, practice: string, kind: Kind, extension: string): string {
  const date = startedAt.slice(0, 10);
  const time = startedAt.slice(11, 13) + startedAt.slice(14, 16);
  const slug =
    practice
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'sit';
  return `pulse-${date}-${time}-${slug}-${kind}.${extension}`;
}

export function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function svgImage(svg: string, size: number): Promise<HTMLImageElement> {
  const sized = svg.replace('<svg ', `<svg width="${size}" height="${size}" `);
  const url = URL.createObjectURL(new Blob([sized], { type: 'image/svg+xml' }));
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } finally {
    URL.revokeObjectURL(url);
  }
  return image;
}

export function canvas(width: number, height: number, paper: string | null): CanvasRenderingContext2D {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  const context = element.getContext('2d')!;
  if (paper) {
    context.fillStyle = paper;
    context.fillRect(0, 0, width, height);
  }
  return context;
}

export function png(context: CanvasRenderingContext2D): Promise<Blob> {
  return new Promise((resolve, reject) =>
    context.canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("couldn't draw the picture"))), 'image/png'),
  );
}

/** A seal SVG drawn alone on a square canvas. */
export async function sealPng(svg: string, size: number, paper: string | null): Promise<Blob> {
  const context = canvas(size, size, paper);
  context.drawImage(await svgImage(svg, size), 0, 0, size, size);
  return png(context);
}
