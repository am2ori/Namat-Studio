import { describe, expect, it } from 'vitest';
import { parsePageRange } from '../../src/services/pageRange';

describe('parsePageRange', () => {
  it('parses single pages and ranges', () => {
    expect(parsePageRange('1-3, 5', 10)).toEqual([1, 2, 3, 5]);
  });
  it('supports open ended ranges', () => {
    expect(parsePageRange('8-', 10)).toEqual([8, 9, 10]);
    expect(parsePageRange('-2', 10)).toEqual([1, 2]);
  });
  it('drops out of range numbers, duplicates and junk', () => {
    expect(parsePageRange('0, 3, 3, 99, abc, 2-4', 5)).toEqual([3, 2, 4]);
    expect(parsePageRange('', 5)).toEqual([]);
  });
  it('keeps the order typed, a page named twice at its first place', () => {
    expect(parsePageRange('3,1,2', 5)).toEqual([3, 1, 2]);
    expect(parsePageRange('4, 2-5, 1', 5)).toEqual([4, 2, 3, 5, 1]);
  });
  it('reads a range written backwards from its first page to its last', () => {
    expect(parsePageRange('5-3, 2', 5)).toEqual([5, 4, 3, 2]);
    expect(parsePageRange('9-4', 5)).toEqual([5, 4]);
    expect(parsePageRange('9-7', 5)).toEqual([]);
    // With an end left out there is nothing to turn round.
    expect(parsePageRange('7-', 5)).toEqual([]);
  });
  it('accepts Arabic digits and separators', () => {
    expect(parsePageRange('١-٣،٥', 10)).toEqual([1, 2, 3, 5]);
  });
});
