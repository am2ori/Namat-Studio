import { describe, expect, it } from 'vitest';
import { answerField, oncePerField } from '../../src/services/formFields';
import type { PdfFormField } from '../../src/types/pdf';

const box = (id: string, patch: Partial<PdfFormField> = {}): PdfFormField => ({
  id,
  fieldName: 'a',
  group: 'a',
  pageNumber: 1,
  fieldType: 'text',
  x: 0,
  y: 0,
  width: 0.1,
  height: 0.1,
  value: '',
  ...patch,
});

describe('one field with several boxes', () => {
  it('has one answer, and one line in a list', () => {
    const fields = [box('1'), box('2'), box('3', { fieldName: 'b', group: 'b' })];
    expect(answerField(fields, '2', 'x').map((f) => f.value)).toEqual(['x', 'x', '']);
    expect(oncePerField(fields).map((f) => f.id)).toEqual(['1', '3']);
  });

  it('ticks the boxes of the same choice together, and gives up the other choice', () => {
    const button = (id: string, choice: string) =>
      box(id, { fieldType: 'radio', radioButtonValue: choice, value: id === '3' });
    const fields = [button('1', 'x'), button('2', 'x'), button('3', 'y')];
    expect(answerField(fields, '1', true).map((f) => f.value)).toEqual([true, true, false]);
  });
});
