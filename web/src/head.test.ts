// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import page from '../index.html?raw';
import { IKI, VERMILION } from './mark';

const SITE = 'https://pulse.pilgrimapp.org/';
const head = new DOMParser().parseFromString(page, 'text/html');

function meta(key: string): string | null {
  return head.querySelector(`meta[name="${key}"], meta[property="${key}"]`)?.getAttribute('content') ?? null;
}

function link(rel: string): string | null {
  return head.querySelector(`link[rel="${rel}"]`)?.getAttribute('href') ?? null;
}

const HERE = import.meta.url;

/** A file the site serves from its root, as the build copies it from web/public. */
function served(name: string): Uint8Array {
  const url = new URL(`../public/${name}`, HERE);
  const path = decodeURIComponent(url.pathname);
  return readFileSync(url.protocol === 'file:' ? path : `.${path.replace(/^\/src/, '')}`);
}

function text(name: string): string {
  return new TextDecoder().decode(served(name));
}

function pngSize(bytes: Uint8Array): [number, number] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return [view.getUint32(16), view.getUint32(20)];
}

function jpegSize(bytes: Uint8Array): [number, number] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 2; at < bytes.length; at += 2 + view.getUint16(at + 2)) {
    const marker = view.getUint16(at);
    if (marker === 0xffc0 || marker === 0xffc2) return [view.getUint16(at + 7), view.getUint16(at + 5)];
  }
  throw new Error('no frame header');
}

describe('the page’s head', () => {
  it('names pulse and says what it is, for search results', () => {
    // #given
    const said = [head.title, meta('description'), link('canonical')];
    // #then
    expect(said).toEqual([
      'pulse — a meditation recorder for the Polar H10',
      'Wear a Polar H10 while you meditate. pulse records your heart and breath in your browser and leaves each sit behind as a seal. Free, no account, nothing uploaded.',
      SITE,
    ]);
  });

  it('gives link previews a title, a description, and a 1200×630 picture of the lake', () => {
    // #given
    const image = `${SITE}og.jpg`;
    // #when
    const preview = {
      type: meta('og:type'),
      site: meta('og:site_name'),
      url: meta('og:url'),
      title: meta('og:title'),
      described: meta('og:description') !== null && meta('twitter:description') !== null,
      image: [meta('og:image'), meta('og:image:width'), meta('og:image:height'), meta('twitter:image')],
      alt: /lake.*seal/.test(meta('og:image:alt') ?? '') && meta('og:image:alt') === meta('twitter:image:alt'),
      card: meta('twitter:card'),
      size: jpegSize(served('og.jpg')),
    };
    // #then
    expect(preview).toEqual({
      type: 'website',
      site: 'pulse',
      url: SITE,
      title: 'pulse — every sit leaves a seal',
      described: true,
      image: [image, '1200', '630', image],
      alt: true,
      card: 'summary_large_image',
      size: [1200, 630],
    });
  });

  it('has an icon, a home-screen icon, and a browser bar the color of the paper', () => {
    // #given
    const colors = [...head.querySelectorAll('meta[name="theme-color"]')].map((tag) => [
      tag.getAttribute('media'),
      tag.getAttribute('content'),
    ]);
    // #when
    const icons = [link('icon'), text('favicon.svg').startsWith('<svg'), link('apple-touch-icon'), pngSize(served('apple-touch-icon.png'))];
    // #then
    expect([icons, colors]).toEqual([
      ['/favicon.svg', true, '/apple-touch-icon.png', [180, 180]],
      [
        ['(prefers-color-scheme: light)', '#F3F1EB'],
        ['(prefers-color-scheme: dark)', '#12161D'],
      ],
    ]);
  });

  it('stands on paper until a page says otherwise, so a page that can’t start still has its margins', () => {
    // #then
    expect(head.body.dataset.ground).toBe('paper');
  });

  it('wears pulse’s own seal as its icon', () => {
    // #given
    const icon = text('favicon.svg');
    // #then
    expect([icon.includes(IKI), icon.includes(VERMILION.dark)]).toEqual([true, true]);
  });

  it('tells crawlers they are welcome, and where its one page is', () => {
    // #given
    const robots = text('robots.txt');
    const sitemap = new DOMParser().parseFromString(text('sitemap.xml'), 'application/xml');
    // #when
    const said = [
      robots.includes('User-agent: *') && robots.includes('Allow: /'),
      robots.includes(`Sitemap: ${SITE}sitemap.xml`),
      [...sitemap.getElementsByTagName('loc')].map((loc) => loc.textContent),
    ];
    // #then
    expect(said).toEqual([true, true, [SITE]]);
  });

  it('describes itself to search engines as a free web app', () => {
    // #given
    const data = JSON.parse(head.querySelector('script[type="application/ld+json"]')?.textContent ?? 'null');
    // #when
    const app = [data?.['@type'], data?.name, data?.url, data?.isAccessibleForFree, data?.offers?.price];
    // #then
    expect(app).toEqual(['WebApplication', 'pulse', SITE, true, '0']);
  });
});
