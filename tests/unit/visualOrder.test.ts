import { describe, expect, it } from 'vitest';
import { visualOrder } from '../../src/services/visualOrder';

const seen = (line: string, rtl = true) => visualOrder(line, rtl).join('');
const back = (text: string) => Array.from(text).reverse().join('');

describe('a line as it stands on the page', () => {
  it('is reversed for Arabic, with each mark before its letter', () => {
    expect(seen('سلام')).toBe(back('سلام'));
    expect(seen('مُحَ')).toBe(back('مُحَ'));
  });

  it('keeps numbers and Latin words readable', () => {
    expect(seen('رقم 125')).toBe('125 ' + back('رقم'));
    expect(seen('بتاريخ ١٢.٥')).toBe('١٢.٥ ' + back('بتاريخ'));
    expect(seen('قال hello world (نعم)')).toBe(')' + back('نعم') + '( hello world ' + back('قال'));
  });

  it('leaves a left-to-right line, and turns an Arabic word inside it', () => {
    expect(seen('total 40 (net)', false)).toBe('total 40 (net)');
    // The space after a number that belongs to the Latin words stays on the Latin side.
    expect(seen('net 40 دينار now', false)).toBe('net 40 ' + back('دينار') + ' now');
    expect(seen('say سلام عليكم now', false)).toBe('say ' + back('سلام عليكم') + ' now');
  });
});
