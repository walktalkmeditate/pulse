import { describe, expect, it } from 'vitest';
import { capital, counted, numberWords } from './spoken';

describe('numbers in words', () => {
  it('are spelled out below a hundred', () => {
    // #then
    expect([0, 1, 13, 20, 21, 45, 60, 99].map(numberWords)).toEqual([
      'no',
      'one',
      'thirteen',
      'twenty',
      'twenty-one',
      'forty-five',
      'sixty',
      'ninety-nine',
    ]);
  });

  it('stay figures from a hundred', () => {
    // #then
    expect([100, 600].map(numberWords)).toEqual(['100', '600']);
  });

  it('count one thing or several', () => {
    // #then
    expect([counted(1, 'breath'), counted(7, 'breath'), counted(0, 'sit')]).toEqual(['one breath', 'seven breaths', 'no sits']);
  });

  it('can begin a sentence', () => {
    // #then
    expect([capital('thirteen sits'), capital('')]).toEqual(['Thirteen sits', '']);
  });
});
