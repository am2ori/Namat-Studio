/**
 * The bytes of a document version that is not on the screen (an undo step, the saved state): held as a blob, which the
 * browser keeps outside the page's memory. A version keeps its identity wherever it is, as an array or as a blob.
 */
import type { History } from '../state/history';
import { isNativeContent, readWhole, type NativeContent } from './nativeCopy';

export interface ParkedContent {
  readonly blob: Blob;
  readonly byteLength: number;
}

/** An array, a blob, or on phones a copy that the native side keeps. */
export type PdfContent = Uint8Array | ParkedContent | NativeContent;

/** What can stand for an array outside the page. */
type Outside = ParkedContent | NativeContent;

const versions = new WeakMap<object, number>();
const parkedForms = new WeakMap<Uint8Array, Outside>();
let nextVersion = 1;

/**
 * Whether content may be kept as a blob, which stays outside the page's memory: undo steps, the saved state and
 * "Recent files". Proved in Chromium only. WebKit (the Mac app, the Linux app, iPhone and iPad) keeps a page's blobs in
 * a process that the system may end on its own, and stored blobs there are not proved to stay readable: unsaved work can
 * be the only thing in them. To be lifted for an engine once writing, restarting and reading back was tried on it.
 */
export const keepsBlobs = (): boolean => {
  const data = (typeof navigator !== 'undefined' ? navigator : undefined) as
    { userAgentData?: { brands: { brand: string }[] } } | undefined;
  return Boolean(data?.userAgentData?.brands.some(({ brand }) => brand === 'Chromium'));
};

/** Page operations replace the bytes with a new array, so each array is a version, and so is what came from it. */
export function versionOf(content: PdfContent): number {
  let version = versions.get(content);
  if (version === undefined) {
    version = nextVersion++;
    versions.set(content, version);
  }
  return version;
}

/**
 * Makes the blob of an array and reads from it: only one that answers with the right size and end takes the array's
 * place (`parkUnless`). Where that fails, or blobs are not kept, the array stays.
 */
export async function provePark(content: PdfContent): Promise<void> {
  if (!(content instanceof Uint8Array) || parkedForms.has(content) || !keepsBlobs()) return;
  try {
    const blob = new Blob([content as BlobPart]);
    const end = new Uint8Array(await blob.slice(-1).arrayBuffer());
    if (blob.size !== content.byteLength || end[0] !== content[content.byteLength - 1]) return;
    const parked = { blob, byteLength: content.byteLength };
    versions.set(parked, versionOf(content));
    parkedForms.set(content, parked);
  } catch (err) {
    console.warn('Could not park a version:', err);
  }
}

/** The bytes again. Rejects when the browser cannot give the blob back. */
export async function readContent(content: PdfContent): Promise<Uint8Array> {
  if (content instanceof Uint8Array) return content;
  const bytes =
    __MOBILE__ && isNativeContent(content)
      ? await readWhole(content)
      : new Uint8Array(await (content as ParkedContent).blob.arrayBuffer());
  versions.set(bytes, versionOf(content));
  parkedForms.set(bytes, content);
  return bytes;
}

/** The state itself where it shows the version on the screen or has no proved blob, else with that in its place. */
export function parkUnless<T extends { pdfBytes: PdfContent }>(state: T, onScreen: number): T {
  if (!(state.pdfBytes instanceof Uint8Array) || versionOf(state.pdfBytes) === onScreen) return state;
  const parked = parkedForms.get(state.pdfBytes);
  return parked ? { ...state, pdfBytes: parked } : state;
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

/** What stands for a content outside the page: itself, or what an array was read from or parked as. */
export const outsideFormOf = (content: PdfContent): object =>
  (content instanceof Uint8Array ? parkedForms.get(content) : undefined) ?? content;
