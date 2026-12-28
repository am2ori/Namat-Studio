/**
 * The selected text of the pages as a person reads it; empty when no text of a page is selected. `textSelection.ts` puts the
 * real function here when it is loaded, together with the first page.
 */
export const selectedText = { of: (_selection: Selection | null): string => '' };
