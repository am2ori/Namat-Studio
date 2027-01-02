import { describe, expect, it } from 'vitest';
import { formatAtFirst, pageNumberDir, pageNumberText } from '../../src/services/pageNumberText';

describe('the number of a page', () => {
  it('is written in Arabic, in English or in digits alone', () => {
    expect(pageNumberText('arabic', 2, 5)).toBe('صفحة 2 من 5');
    expect(pageNumberText('english', 2, 5)).toBe('Page 2 of 5');
    expect(pageNumberText('numeric', 2, 5)).toBe('2 / 5');
    expect(pageNumberDir('arabic')).toBe('rtl');
    expect(pageNumberDir('english')).toBe('ltr');
  });

  it('has the words of the interface when it is switched on, and digits stay digits', () => {
    expect(formatAtFirst('arabic', 'en')).toBe('english');
    expect(formatAtFirst('english', 'ar')).toBe('arabic');
    expect(formatAtFirst('numeric', 'en')).toBe('numeric');
  });
});
