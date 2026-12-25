import { describe, expect, it } from 'vitest';
import { capital, counted, lengthWords, numberWords, practiceWords } from './spoken';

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

describe('a sit in words', () => {
  it('names each practice as the sentence does, and your own as you typed it', () => {
    // #then
    expect(['breath', 'zazen', 'metta', 'body-scan', 'open-awareness', 'tea in the garden'].map(practiceWords)).toEqual([
      'the breath',
      'zazen',
      'metta',
      'a body scan',
      'open awareness',
      'tea in the garden',
    ]);
  });

  it('says how long it is, or that it has no end', () => {
    // #then
    expect([null, 1, 25, 600].map(lengthWords)).toEqual([
      'as long as it takes',
      'one minute',
      'twenty-five minutes',
      '600 minutes',
    ]);
  });
});
