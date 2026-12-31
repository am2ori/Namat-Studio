import type { DocEdits, KeptEdits } from '../types/pdf';
import { versionOf } from './pdfContent';

/** Only the parts of a document tab that make up "the user's work". */
export function editsOf(tab: DocEdits): DocEdits {
  const { pdfBytes, annotations, formFields, watermark, pageNumbers, metadata } = tab;
  return { pdfBytes, annotations, formFields, watermark, pageNumbers, metadata };
}

/**
 * A compact fingerprint of everything the user can change. Pictures (signatures, stamps) are reduced to their length
 * and ends so fingerprinting stays cheap. Text is never shortened: a digit corrected in the middle is a change.
 */
// The bytes count by their version: page operations (rotate, delete, merge...) make a new one.
export function editSignature(state: KeptEdits): string {
  return JSON.stringify(
    [
      versionOf(state.pdfBytes),
      state.annotations,
      state.formFields,
      state.watermark,
      state.pageNumbers,
      state.metadata,
    ],
    (_key, value) =>
      typeof value === 'string' && value.length > 200 && value.startsWith('data:')
        ? `#${value.length}:${value.slice(0, 40)}:${value.slice(-40)}`
        : value
  );
}

/** True when the tab holds changes that were not saved since it was opened or last saved. */
export function hasUnsavedChanges(tab: DocEdits & { savedSignature?: string }): boolean {
  return tab.savedSignature !== undefined && editSignature(tab) !== tab.savedSignature;
}
