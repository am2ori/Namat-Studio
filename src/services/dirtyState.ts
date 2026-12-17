import type { OpenPdfDocumentTab } from '../types/pdf';

/** The parts of a document tab that make up "the user's unsaved work". */
export type EditState = Pick<
  OpenPdfDocumentTab,
  'pdfBytes' | 'annotations' | 'formFields' | 'watermark' | 'pageNumbers' | 'metadata'
>;

// Page operations (rotate, delete, merge...) replace `pdfBytes` with a new array, so identity is the signal.
const bytesIds = new WeakMap<object, number>();
let nextBytesId = 1;
function bytesId(bytes: object): number {
  let id = bytesIds.get(bytes);
  if (id === undefined) {
    id = nextBytesId++;
    bytesIds.set(bytes, id);
  }
  return id;
}

/**
 * A compact fingerprint of everything the user can change. Long strings (signature / stamp images
 * as data URLs) are reduced to their length and ends so fingerprinting stays cheap.
 */
export function editSignature(state: EditState): string {
  return JSON.stringify(
    [bytesId(state.pdfBytes), state.annotations, state.formFields, state.watermark, state.pageNumbers, state.metadata],
    (_key, value) =>
      typeof value === 'string' && value.length > 200
        ? `#${value.length}:${value.slice(0, 40)}:${value.slice(-40)}`
        : value
  );
}

/** True when the tab holds changes that were not saved since it was opened or last saved. */
export function hasUnsavedChanges(tab: EditState & { savedSignature?: string }): boolean {
  return tab.savedSignature !== undefined && editSignature(tab) !== tab.savedSignature;
}

const unsavedCache = new WeakMap<object, ReadonlySet<string>>();

/**
 * Ids of the tabs that hold unsaved changes. The answer is remembered per `tabs` array, so every
 * caller (the tabs bar, the "leave page?" guard) shares one calculation per change of the tabs.
 */
export function unsavedTabIds(
  tabs: readonly (EditState & { id: string; savedSignature?: string })[]
): ReadonlySet<string> {
  let ids = unsavedCache.get(tabs);
  if (!ids) {
    ids = new Set(tabs.filter((tab) => hasUnsavedChanges(tab)).map((tab) => tab.id));
    unsavedCache.set(tabs, ids);
  }
  return ids;
}
