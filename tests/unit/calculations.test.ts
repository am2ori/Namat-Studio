import { describe, expect, it } from 'vitest';
import {
  numberIn,
  readCalculation,
  readNumberFormat,
  recalculate,
  writeNumber,
} from '../../src/services/calculations';
import type { PdfFormField } from '../../src/types/pdf';

const field = (fieldName: string, value: string, patch: Partial<PdfFormField> = {}): PdfFormField => ({
  id: fieldName,
  fieldName,
  pageNumber: 1,
  fieldType: 'text',
  x: 0,
  y: 0,
  width: 0.1,
  height: 0.1,
  value,
  ...patch,
});

describe('the standard calculations of forms', () => {
  it('are read from the two ways of writing their list, and nothing else is', () => {
    expect(readCalculation('AFSimple_Calculate("PRD", new Array("price", "count"));')).toEqual({
      op: 'PRD',
      of: ['price', 'count'],
    });
    expect(readCalculation('AFSimple_Calculate("SUM", "a, b")')).toEqual({ op: 'SUM', of: ['a', 'b'] });
    expect(readCalculation('event.value = 1;')).toBeNull();
    expect(readCalculation('AFSimple_Calculate("SUM", new Array("a")); app.alert(1);')).toBeNull();
  });

  it('write a number with the decimals and separators of the field', () => {
    expect(readNumberFormat('AFNumber_Format(2, 2, 0, 0, "", false);')).toEqual({ decimals: 2, style: 2 });
    expect([0, 1, 2, 3].map((style) => writeNumber(-1234.5, { decimals: 2, style }))).toEqual([
      '-1,234.50',
      '-1234.50',
      '-1.234,50',
      '-1234,50',
    ]);
    expect(writeNumber(0.1 + 0.2)).toBe('0.3');
    expect([numberIn('1,234.5'), numberIn('1.234,5', 2), numberIn('١٢٫٥'), numberIn('word')]).toEqual([
      1234.5, 1234.5, 12.5, 0,
    ]);
  });

  it('are worked out in order, a parent standing for all under it', () => {
    const fields = [
      field('items.a', '2'),
      field('items.b', '3'),
      field('grand', '', { calculation: { op: 'PRD', of: ['sum', 'two'] }, calculationOrder: 1 }),
      field('sum', '', { calculation: { op: 'SUM', of: ['items'] }, calculationOrder: 0 }),
      field('two', '2'),
    ];
    const out = Object.fromEntries(recalculate(fields).map((f) => [f.fieldName, f.value]));
    expect([out.sum, out.grand]).toEqual(['5', '10']);
  });
});
