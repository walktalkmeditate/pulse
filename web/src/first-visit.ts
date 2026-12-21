import { beginLink } from './begin';
import { el, picture, prose } from './dom';
import { EVERY_MARK, keyLines, sealKey } from './key';
import { importButton } from './transfer';

/**
 * The website's home page before this browser holds any sits: an example
 * seal, what pulse does, how to read a seal, and the way in.
 */
export function firstVisit(sealSvg: string, onImport: (files: File[]) => void): HTMLElement {
  const seal = picture(sealSvg, 'first-seal');
  seal.setAttribute('role', 'img');
  seal.setAttribute('aria-label', 'An example seal');
  return el(
    'section',
    { class: 'first-visit' },
    seal,
    el('h1', {}, 'Every sit leaves a seal.'),
    el(
      'p',
      {},
      'pulse listens to a Polar H10 strap while you meditate, then draws what your heart and breath did. Nothing is scored and nothing is better than anything else.',
    ),
    sealKey(keyLines(EVERY_MARK), 'How to read a seal'),
    el('p', { class: 'actions' }, beginLink(), ...importButton('Import sits', 'begin quiet', onImport)),
    el('p', { class: 'small' }, 'Recording needs a Polar H10 and Chrome or Edge.'),
    el('p', {}, ...prose('Recording in your terminal? Bring your sits here with `pulse export`.')),
    el('p', { class: 'small' }, 'Your sits stay in this browser; nothing is uploaded.'),
  );
}
