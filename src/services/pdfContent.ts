/**
 * The bytes of a document version that is not on the screen (an undo step, the saved state): held as a blob, which the
 * browser keeps outside the page's memory. A version keeps its identity wherever it is, as an array or as a blob.
 */
import type { History } from '../state/history';

export interface ParkedContent {
  readonly blob: Blob;
  readonly byteLength: number;
}

export type PdfContent = Uint8Array | ParkedContent;

const versions = new WeakMap<object, number>();
const parkedForms = new WeakMap<Uint8Array, ParkedContent>();
let nextVersion = 1;

/** Page operations replace the bytes with a new array, so each array is a version, and so is what came from it. */
export function versionOf(content: PdfContent): number {
  let version = versions.get(content);
  if (version === undefined) {
    version = nextVersion++;
    versions.set(content, version);
  }
  return version;
}

export function park(content: PdfContent): ParkedContent {
  if (!(content instanceof Uint8Array)) return content;
  let parked = parkedForms.get(content);
  if (!parked) {
    parked = { blob: new Blob([content as BlobPart]), byteLength: content.byteLength };
    versions.set(parked, versionOf(content));
    parkedForms.set(content, parked);
  }
  return parked;
}

/** The bytes again. Rejects when the browser cannot give the blob back. */
export async function readContent(content: PdfContent): Promise<Uint8Array> {
  if (content instanceof Uint8Array) return content;
  const bytes = new Uint8Array(await content.blob.arrayBuffer());
  versions.set(bytes, versionOf(content));
  parkedForms.set(bytes, content);
  return bytes;
}

/** The state itself where it shows the version on the screen (or is parked already), else with its bytes parked. */
export function parkUnless<T extends { pdfBytes: PdfContent }>(state: T, onScreen: number): T {
  if (!(state.pdfBytes instanceof Uint8Array) || versionOf(state.pdfBytes) === onScreen) return state;
  return { ...state, pdfBytes: park(state.pdfBytes) };
}

/** The same history where nothing had to be parked. */
export function parkHistory<T extends { pdfBytes: PdfContent }>(
  history: History<T>,
  onScreen: number
): History<T> {
  const parkAll = (states: T[]) => states.map((state) => parkUnless(state, onScreen));
  const past = parkAll(history.past);
  const future = parkAll(history.future);
  const same = (a: T[], b: T[]) => a.every((state, i) => state === b[i]);
  return same(past, history.past) && same(future, history.future) ? history : { ...history, past, future };
}
