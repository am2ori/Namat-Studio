import { describe, expect, it } from 'vitest';
import { editSignature, hasUnsavedChanges } from '../../src/services/dirtyState';
import type { EditState } from '../../src/services/dirtyState';

const base = (): EditState => ({
  pdfBytes: new Uint8Array([1, 2, 3]),
  annotations: [],
  formFields: [],
  watermark: { enabled: false, text: '', color: '#000', opacity: 0.2, fontSize: 40, diagonal: true },
  pageNumbers: { enabled: false, position: 'bottom-center', format: 'numeric' },
  metadata: { title: 't', author: 'a', subject: 's', keywords: 'k' },
});

describe('unsaved changes detection', () => {
  it('is clean when nothing changed, even for a structurally identical copy', () => {
    const state = base();
    const saved = editSignature(state);
    expect(hasUnsavedChanges({ ...state, annotations: [...state.annotations], savedSignature: saved })).toBe(
      false
    );
  });

  it('notices a changed watermark, page numbers, metadata or annotation', () => {
    const state = base();
    const saved = editSignature(state);
    expect(
      hasUnsavedChanges({ ...state, watermark: { ...state.watermark, enabled: true }, savedSignature: saved })
    ).toBe(true);
    expect(
      hasUnsavedChanges({
        ...state,
        pageNumbers: { ...state.pageNumbers, enabled: true },
        savedSignature: saved,
      })
    ).toBe(true);
    expect(
      hasUnsavedChanges({ ...state, metadata: { ...state.metadata, title: 'x' }, savedSignature: saved })
    ).toBe(true);
    const annotation = {
      id: 'a',
      pageNumber: 1,
      type: 'rect',
      x: 0,
      y: 0,
      width: 0.1,
      height: 0.1,
      color: '#000',
      opacity: 1,
      strokeWidth: 1,
      fontSize: 12,
      createdAt: 0,
    } as const;
    expect(hasUnsavedChanges({ ...state, annotations: [annotation], savedSignature: saved })).toBe(true);
  });

  it('notices page operations, which replace the PDF bytes', () => {
    const state = base();
    const saved = editSignature(state);
    expect(hasUnsavedChanges({ ...state, pdfBytes: new Uint8Array([1, 2, 3]), savedSignature: saved })).toBe(
      true
    );
  });

  it('returns to clean once the new state is recorded as saved', () => {
    const edited = { ...base(), watermark: { ...base().watermark, enabled: true } };
    expect(hasUnsavedChanges({ ...edited, savedSignature: editSignature(edited) })).toBe(false);
  });

  it('copes with huge signature images without a huge fingerprint', () => {
    const state = base();
    const image = 'data:image/png;base64,' + 'A'.repeat(500_000);
    const annotation = {
      id: 's',
      pageNumber: 1,
      type: 'signature',
      x: 0,
      y: 0,
      width: 0.1,
      height: 0.1,
      color: '#000',
      opacity: 1,
      strokeWidth: 1,
      fontSize: 12,
      createdAt: 0,
      imageDataUrl: image,
    } as const;
    expect(editSignature({ ...state, annotations: [annotation] }).length).toBeLessThan(2000);
  });

  it('treats a tab without a baseline as clean', () => {
    expect(hasUnsavedChanges(base())).toBe(false);
  });

  it('notices one digit corrected in the middle of a long text', () => {
    const state = base();
    const note = (amount: string) => ({
      id: 'n',
      pageNumber: 1,
      type: 'note' as const,
      x: 0,
      y: 0,
      width: 0.1,
      height: 0.1,
      color: '#000',
      opacity: 1,
      strokeWidth: 1,
      fontSize: 12,
      createdAt: 0,
      text: `${'The first half of a long note. '.repeat(5)}${amount}${' And the second half of it.'.repeat(5)}`,
    });
    const saved = editSignature({ ...state, annotations: [note('1500')] });
    expect(hasUnsavedChanges({ ...state, annotations: [note('1900')], savedSignature: saved })).toBe(true);
    expect(hasUnsavedChanges({ ...state, annotations: [note('1500')], savedSignature: saved })).toBe(false);
  });
});
