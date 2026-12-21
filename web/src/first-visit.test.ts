// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { firstVisit } from './first-visit';

const SEAL = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g stroke="#7a5c36"></g></svg>';

function visit(picked: string[][] = []): HTMLElement {
  return firstVisit(SEAL, (files) => void picked.push(files.map((file) => file.name)));
}

describe('the first visit', () => {
  it('shows an example seal, says what pulse does, and that nothing leaves the browser', () => {
    // #given
    const page = visit();
    // #when
    const seal = page.querySelector('.first-seal');
    const paragraphs = [...page.querySelectorAll('p')].map((p) => p.textContent);
    // #then
    expect([seal?.getAttribute('role'), seal?.getAttribute('aria-label'), seal?.querySelector('svg') !== null]).toEqual([
      'img',
      'An example seal',
      true,
    ]);
    expect(page.querySelector('h1')?.textContent).toBe('Every sit leaves a seal.');
    expect(paragraphs).toEqual([
      'pulse listens to a Polar H10 strap while you meditate, then draws what your heart and breath did. Nothing is scored and nothing is better than anything else.',
      'Begin a sitImport sits',
      'Recording needs a Polar H10 and Chrome or Edge.',
      'Recording in your terminal? Bring your sits here with pulse export.',
      'Your sits stay in this browser; nothing is uploaded.',
    ]);
    expect(page.querySelector('a.begin')?.getAttribute('href')).toBe('#/begin');
    expect(page.querySelector('code')?.textContent).toBe('pulse export');
  });

  it('unfolds the whole key under “How to read a seal”', () => {
    // #given
    const page = visit();
    // #when
    const key = page.querySelector('details.seal-key');
    // #then
    expect(key?.querySelector('summary')?.textContent).toBe('How to read a seal');
    expect(key?.querySelectorAll('li')).toHaveLength(7);
    expect(key?.querySelector('li')?.textContent).toBe('A ring for every five minutes, from the outside in.');
  });

  it('imports the zips and session files picked', () => {
    // #given
    const picked: string[][] = [];
    const page = visit(picked);
    const input = page.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [new File([''], 'pulse-sits.zip')] });
    // #when
    input.dispatchEvent(new Event('change'));
    // #then
    expect(picked).toEqual([['pulse-sits.zip']]);
    expect(page.querySelector('button.begin')?.textContent).toBe('Import sits');
  });
});
