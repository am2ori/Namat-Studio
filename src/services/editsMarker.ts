/**
 * How a PDF that holds edits of this app is recognized. Apart from `editablePdf.ts`, which reads and writes them and is
 * loaded only when it is needed.
 */
export const NAMAT_EDITS_FILENAME = 'namat-studio-edits.v1.json';
export const NAMAT_OVERLAY_KEY = 'NamatOverlay';
export const NAMAT_CATALOG_KEY = 'NamatEdits';

function containsAscii(bytes: Uint8Array, needle: string): boolean {
  const nLen = needle.length;
  if (bytes.length < nLen) return false;
  const first = needle.charCodeAt(0);
  outer: for (let i = 0; i <= bytes.length - nLen; i++) {
    if (bytes[i] !== first) continue;
    for (let j = 1; j < nLen; j++) {
      if (bytes[i + j] !== needle.charCodeAt(j)) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * Fast ASCII marker check on raw PDF bytes so opening ordinary PDFs never has to download the lazy
 * `pdf-lib` chunk just to check whether an embedded Namat Studio edits payload is present.
 */
export function hasNamatEditsMarker(bytes: Uint8Array): boolean {
  return containsAscii(bytes, `/${NAMAT_CATALOG_KEY}`) || containsAscii(bytes, NAMAT_EDITS_FILENAME);
}
