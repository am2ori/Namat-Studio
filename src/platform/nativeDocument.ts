/**
 * What the Android and iPhone/iPad apps do with files, written once for both. The native halves are in
 * `mobile/plugins/document` (Kotlin and Swift); only `mobileNative.ts` talks to them.
 *
 * Three rules hold for every function:
 * - Whole documents never pass through the bridge between page and native code. The page reads a document from
 *   `NativeDocument.url` with `fetch`, and hands one over in pieces (a "stage", a file of the app).
 * - A save either puts the whole new document in place or leaves the old one as it was, also when the app is killed or
 *   the storage is full in the middle.
 * - The user changing their mind is an answer (`cancelled`), not an error. A rejected promise is a fault, and its `code`
 *   says which.
 */

/** A document that the user chose or sent to the app. */
export interface NativeDocument {
  /** Names the document to the native side. Means nothing to the page. */
  ref: string;
  /** File name with extension, as the user knows it. */
  name: string;
  /** In bytes. */
  size: number;
  /** SHA-256 of the content behind `url` in hex, made while the app copied it: the page need not read it all for that. */
  sha256: string;
  /**
   * Where the page reads the content, whole or in parts (`Range`; an answer may hold more than was asked for). A copy of
   * its own in the app's storage: it never changes, there may be several of one document, and it stays until `release`
   * or until the page starts anew.
   */
  url: string;
  /** The app or cloud it comes from lets us write into this very document. */
  canOverwrite: boolean;
  /** `reopen` can find it again after the app was closed. */
  isLasting: boolean;
}

/** Edits that were not saved yet, kept so that nothing is lost when the system ends the app. */
export interface NativeDraft {
  id: string;
  /** What the page wrote beside it (JSON). */
  meta: string;
  url: string;
  size: number;
  /** Milliseconds since 1970. */
  changedAt: number;
}

/**
 * Codes of rejected promises:
 * `NO_SPACE` storage is full; `NO_ACCESS` the system refuses the file; `UNREADABLE` it cannot be read (offline cloud
 * file, broken transfer); `UNKNOWN_STAGE` there is no such stage; `NO_COPY` there is no such copy; `NO_CONTENT`
 * (keepDraft without `stage`) the draft has no content yet; `NO_PRINTER` this device cannot print;
 * `UNCONFIRMED` (saving) the app that keeps the document took everything but has not confirmed it in 90 s: it may still
 * arrive, so this is no failure and nothing is written again, and the document stays unsaved; `FAILED` everything else,
 * with the reason in the message.
 */
export type NativeDocumentErrorCode =
  | 'NO_SPACE'
  | 'NO_ACCESS'
  | 'UNREADABLE'
  | 'UNKNOWN_STAGE'
  | 'NO_COPY'
  | 'NO_CONTENT'
  | 'NO_PRINTER'
  | 'UNCONFIRMED'
  | 'FAILED';

export interface NativeDocumentPlugin {
  /**
   * The system's own picker, PDF files only. Empty when the user went back. `failed` has the names of chosen files that
   * cannot be read; when that is all of them, the promise is rejected with `UNREADABLE`. Where the page may be ended
   * while the answer is on its way (Android), these documents wait for `received` like those that arrive by themselves.
   */
  pick(options: { multiple: boolean }): Promise<{ documents: NativeDocument[]; failed: string[] }>;

  /**
   * One picture, from the picture picker of the system: no permission, and never `<input type="file">`, which offers the
   * camera on an iPhone. JPEG, PNG or WebP; other kinds (HEIC) are handed over as JPEG. The copy behind `url` goes with
   * `release`. When the system ended the app under the picker, the person picks again: nothing was on the page yet.
   */
  pickImage(): Promise<
    { status: 'chosen'; picture: { name: string; url: string } } | { status: 'cancelled' }
  >;

  /**
   * Documents that arrived before the page could listen: the app was started by "open with" or "share", or the system
   * ended the app while the picker was open. Each is given out once. `failed` has the names of those that cannot be read.
   */
  takeWaiting(): Promise<{ documents: NativeDocument[]; failed: string[] }>;

  /** Documents sent to the app while it runs. */
  addListener(
    event: 'documentsArrived',
    listener: (arrived: { documents: NativeDocument[]; failed: string[] }) => void
  ): Promise<{ remove(): Promise<void> }>;

  /**
   * The app begins to take in a document that was chosen or sent: said before the first byte is read, because one from a
   * cloud may have to be downloaded, and a large one takes seconds. For each document, in the order in which `pick` or
   * `documentsArrived` gives them. Not said for `takeWaiting` and `reopen`: there the page is waiting for the answer.
   */
  addListener(
    event: 'documentComing',
    listener: (coming: { name: string }) => void
  ): Promise<{ remove(): Promise<void> }>;

  /** Opens a document of an earlier session. */
  reopen(options: {
    ref: string;
  }): Promise<{ status: 'opened'; document: NativeDocument } | { status: 'missing' }>;

  /**
   * How much memory the device has, as its system says it (Android `ActivityManager.MemoryInfo.totalMem`, iOS
   * `ProcessInfo.physicalMemory`). An app without this call: the page takes it as unknown.
   */
  deviceMemory(): Promise<{ bytes: number }>;

  /**
   * The look the page has chosen, which need not be the device's: what stands behind the status bar and the gesture or
   * button bar, and the colour of their icons, follow it.
   */
  setAppearance(options: { dark: boolean }): Promise<void>;

  /** The user removed documents from "Recent files" (`null`: all). Access to them is given back to the system. */
  forget(options: { refs: string[] | null }): Promise<void>;

  /**
   * The page shows the document: the receipt for one that arrived by itself or was chosen with `pick`. Until then the
   * native side gives it to `takeWaiting` again when the page starts anew, because the system may end the page (and
   * only the page) while it is reading. It does so once more at most: the document may be what ends the page. After
   * that its name is in `failed`, so that the person is told. A document that was saved into since it came is never
   * given in its older form.
   */
  received(options: { url: string }): Promise<void>;

  /**
   * Nothing in the page reads this copy any more: it is deleted, or, when its receipt is still to come, with the
   * receipt. Other copies of the same document stay.
   */
  release(options: { url: string }): Promise<void>;

  /** Begins to hand over a document of the page. */
  beginStage(options: { size: number }): Promise<{ stage: string }>;
  /**
   * The next piece, in order: at most 1 MB before Base64. Android may also take a stage's pieces as bytes, on a channel
   * of its own beside this function (`window.namatStage`, see `mobileNative.ts`); where it is not there, this is the way.
   */
  appendStage(options: { stage: string; base64: string }): Promise<void>;
  /**
   * A stage with the content of a copy (`NativeDocument.url`), made by the native side alone: nothing of it passes through
   * the page. A clone or a link where the file system has them. It does not end with the copy's `release`. Rejected with
   * `NO_COPY` when there is no such copy.
   */
  stageCopy(options: { url: string }): Promise<{ stage: string }>;
  /** Every stage ends with this, whatever was done with it. */
  dropStage(options: { stage: string }): Promise<void>;

  /**
   * Puts the stage in place of a document. `not-writable`: ask the user for another place. A save that has begun goes on to
   * its end when the page is ended or loaded anew. Until then nothing else touches the document: `reopen` of it waits, and
   * what puts interrupted saves right at a start leaves it alone, because it is not interrupted. The page writes down what
   * it hands over before it calls this, so that the next page knows its own save by its content.
   */
  overwrite(options: {
    stage: string;
    ref: string;
  }): Promise<{ status: 'saved'; document: NativeDocument } | { status: 'not-writable' }>;

  /** Asks the user where to put it. */
  saveAs(options: {
    stage: string;
    name: string;
    mimeType: 'application/pdf' | 'image/png' | 'text/plain';
  }): Promise<{ status: 'saved'; document: NativeDocument } | { status: 'cancelled' }>;

  share(options: {
    stage: string;
    name: string;
    mimeType: string;
  }): Promise<{ status: 'shared' | 'cancelled' }>;

  /** The stage is a PDF. Resolves when the dialog of the system is closed. */
  print(options: { stage: string; jobName: string }): Promise<{ status: 'printed' | 'cancelled' }>;

  /**
   * Replaces the draft of this id. Without `stage` only `meta` is replaced and the content stays; rejected with
   * `NO_CONTENT` when there is none yet. Left out of the device's backup. Nothing is ever dropped to make room:
   * rejected with `NO_SPACE` when all drafts together would take more than 500 MB, or leave less than 200 MB free on
   * the device.
   */
  keepDraft(options: { stage?: string; id: string; meta: string }): Promise<void>;
  drafts(): Promise<{ drafts: NativeDraft[] }>;
  dropDrafts(options: { ids: string[] }): Promise<void>;

  /**
   * Small things that must outlive the web view's own storage, which the system may empty: signatures, settings. Text of
   * at most 1 MB for each key, in the app's own files, left out of the device's backup. `null` removes it.
   */
  keep(options: { key: string; value: string | null }): Promise<void>;
  kept(options: { key: string }): Promise<{ value: string | null }>;

  /** Opens a web page or mail address outside the app. */
  openExternal(options: { url: string }): Promise<void>;
}
