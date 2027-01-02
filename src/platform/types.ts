import type { NativeContent } from '../services/nativeCopy';
import type { PdfContent } from '../services/pdfContent';
/**
 * Everything the app needs from the operating system / browser, behind one interface.
 *
 * The UI never touches `showSaveFilePicker`, the desktop host's HTTP API, `window.open` and the like
 * directly; it asks the platform. That keeps the UI free of environment checks, makes each
 * environment testable on its own, and is where a future native shell (Tauri/Electron) plugs in.
 */

import type { EditingCommand } from '../services/shortcuts';

/** A file the user can write back to (File System Access API). */
export interface WritableFileHandle {
  readonly name?: string;
  getFile?(): Promise<File>;
  createWritable(): Promise<{
    write(data: Uint8Array): Promise<void>;
    close(): Promise<void>;
  }>;
}

/** Where an open document came from, so that "save" can write back to it. */
export interface FileSource {
  /** Full path on disk, known to the native Tauri shell or legacy Windows desktop host. */
  desktopFilePath?: string;
  fileHandle?: WritableFileHandle;
}

export interface OpenedFile {
  /** Phones hand over the native copy, which is read in parts; the others the bytes. */
  bytes: PdfContent;
  name: string;
  /** Full path on disk (Tauri desktop app or legacy desktop host). */
  fullPath?: string;
  handle?: WritableFileHandle;
  /** Phones: `fullPath` also opens the file after the app was closed. */
  lasting?: boolean;
}

export type SaveResult =
  | { status: 'cancelled' }
  /** The original cannot be written over (read-only, or locked by another program): ask for another place. */
  | { status: 'not-writable' }
  | {
      status: 'saved';
      /** overwrite = wrote back to the original; picker = user chose a file; download = browser download. */
      how: 'overwrite' | 'picker' | 'download';
      name?: string;
      /** New canonical path on disk when chosen via native desktop Save As (Tauri). */
      fullPath?: string;
      handle?: WritableFileHandle;
      /** As on `OpenedFile`, for the file that was written. */
      lasting?: boolean;
    };

export type ShareResult = 'shared' | 'cancelled' | 'unsupported';

/** A newer version the update server announced. */
export interface AppUpdateInfo {
  version: string;
  currentVersion: string;
  /** Release notes written by the publisher, when the server sent any. */
  notes?: string | null;
  date?: string | null;
}

/**
 * In-app updates of the native desktop app. Only the Tauri shell has this; the web app updates through
 * its service worker and the legacy host through its installer.
 */
export interface AppUpdater {
  /** False when this build carries no updater configuration (test builds, unsigned builds). */
  isEnabled(): Promise<boolean>;
  /** The newer version, or `null` when this one is current. Rejects when the server cannot be reached. */
  check(): Promise<AppUpdateInfo | null>;
  /**
   * Downloads, verifies the signature, installs and restarts the app. It does not return when it
   * succeeds. `total` is `null` when the server did not announce a size.
   */
  install(onProgress: (downloaded: number, total: number | null) => void): Promise<void>;
}

/** What the page does with files dragged over the window. */
export type FileDragState =
  /** PDF files are over the window. */
  | 'over'
  /** Only files that the app cannot open are over it. */
  | 'refused'
  /** PDF files were dropped: they arrive through `onExternalFileOpen`. */
  | 'dropped'
  /** Files were dropped, and none is a PDF. */
  | 'nothing'
  | 'left';

/**
 * Files that the app can reach again by name, without the user choosing them again: paths on a desktop, the native
 * side's own references on phones. Such a name is what `OpenedFile.fullPath` holds.
 */
export interface KnownFiles {
  /**
   * Opens a file again that the user opened in an earlier session, from where it is. `'missing'` when it is no longer
   * there; `'unknown'` when the app was never given that file.
   */
  reopenFile(fullPath: string): Promise<OpenedFile | 'missing' | 'unknown'>;
  /** What a file of this session holds now. Rejects when it cannot be read. */
  readAgain(fullPath: string): Promise<Uint8Array>;
  /** The fingerprint of what a file holds now, where it can be told without reading it. */
  fingerprintOf?(fullPath: string): Promise<string>;
  /** The user removed files from "Recent files" (`null`: all of them). */
  forgetFiles(fullPaths: string[] | null): Promise<void>;
}

/**
 * Things only an app with its own window has to do itself, because there is no browser around it that does them.
 * Present in the Tauri desktop app.
 */
export interface DesktopShell extends KnownFiles {
  /** Tells the window whether closing it would lose work. */
  setUnsavedChanges(unsaved: boolean): void;
  /** Called when the user closes the window while there are unsaved changes. The window stays until `closeWindow`. */
  onCloseRequested(callback: () => void): () => void;
  closeWindow(): Promise<void>;
  onFileDrag(callback: (state: FileDragState) => void): () => void;
  /** Present only where the web view has to be told what a key does to text (Linux, see `editingCommand`). */
  readonly editText?: (command: EditingCommand) => Promise<void>;
  /** Present only where the window has to fill the screen because the page must not (Linux, see `fullscreen.ts`). */
  readonly setFullscreen?: (full: boolean) => Promise<void>;
  /** Opens a web page or mail address in the user's own browser or mail program. */
  openExternal(url: string): Promise<void>;
}

/** Things only the Android and iPhone/iPad apps have. */
export interface MobileShell {
  /** The system's "back" (Android), called only while `setCanGoBack(true)`. */
  onBack(callback: () => void): () => void;
  /** Whether "back" closes something in the app. False: the system leaves the app, with its own animation. */
  setCanGoBack(can: boolean): void;
  /** Opens a web page or mail address outside the app. */
  openExternal(url: string): Promise<void>;
  /** One picture from the system's picture picker, which needs no permission. `null` when the user went back. */
  pickImage(): Promise<{ bytes: Uint8Array; name: string } | null>;
  /**
   * Small texts that must outlive the web view's own storage, which the system may empty: signatures, settings. `null`
   * removes one. Rejects when it could not be written.
   */
  keep(key: string, value: string | null): Promise<void>;
  /** What was kept, or `null`. */
  kept(key: string): Promise<string | null>;
  /** The memory of the device in bytes, or `null` when the system does not say. */
  memory(): Promise<number | null>;
  /** The page's own look, at its start and at each change: the system's bars around it take it. */
  setAppearance(dark: boolean): Promise<void>;
  /** Whether the system may take the list of recent files into its backup. */
  readonly recentInBackup: boolean;
  readonly drafts: DraftStore;
}

/** Phones: copies of unsaved work in the app's own files, one for each entry of "Recent files" that needs one. */
export interface DraftStore {
  /**
   * `content` null: it stays and only `meta` is replaced; rejects with `NO_CONTENT` when there is none yet. A native
   * copy is taken over by the native side, without passing through the page.
   */
  keep(id: string, meta: string, content: Uint8Array | NativeContent | null): Promise<void>;
  drop(ids: string[]): Promise<void>;
  list(): Promise<{ id: string; meta: string }[]>;
  /** The content of one draft; undefined when there is none. */
  read(id: string): Promise<Uint8Array | undefined>;
}

/** One page of a document, drawn for the printer. */
export interface PagePicture {
  file: Blob;
  /** Size of the page in points, as in the PDF. */
  width: number;
  height: number;
}

export interface PlatformAdapter {
  /**
   * - `browser`: web tab or installed mobile/desktop PWA
   * - `desktop-host`: legacy Windows local C# host
   * - `tauri`: Tauri v2 native desktop shell
   * - `mobile-native`: the Android and iPhone/iPad apps (`mobileNative.ts`)
   */
  readonly kind: 'browser' | 'desktop-host' | 'tauri' | 'mobile-native';

  /** Present only where the app can replace itself (the Tauri desktop shell). */
  readonly updates?: AppUpdater;

  /** Present only where the app has its own window (the Tauri desktop shell). */
  readonly desktop?: DesktopShell;

  /** Present only in the Android and iPhone/iPad apps. */
  readonly mobile?: MobileShell;

  /** Present where the app can reach files again by name (the desktop app and the phone apps). */
  readonly files?: KnownFiles;

  /**
   * Shows the native "open" dialog. Resolves to the chosen files (empty when the user cancelled), or
   * `'unsupported'` when this environment has no such dialog and the caller should use <input type=file>.
   * `several`: they are wanted together, as when files are merged in.
   */
  openFiles(options?: { several?: boolean }): Promise<OpenedFile[] | 'unsupported'>;

  /** Writes over the original file when it is known, otherwise asks where to save. */
  saveOverwrite(bytes: Uint8Array, source: FileSource, fileName: string): Promise<SaveResult>;

  /** Always asks for a new location/name. `source` is the document it comes from: the dialog starts next to it. */
  saveAs(bytes: Uint8Array, fileName: string, source?: FileSource): Promise<SaveResult>;

  /**
   * Hands a file to the user: a browser download, or a save dialog in the desktop app. The extension of `fileName`
   * (.pdf, .png or .txt) says what `content` is.
   */
  download(content: Uint8Array, fileName: string, source?: FileSource): Promise<SaveResult>;

  /** True when the OS offers a native file Share Sheet (iOS/Android PWA or mobile-native app). */
  canShareFiles(): boolean;

  /** Opens the native OS Share Sheet (WhatsApp, Mail, AirDrop, Save to Files) for a PDF file. */
  shareFile(bytes: Uint8Array, fileName: string, title?: string): Promise<ShareResult>;

  /**
   * Prints a PDF with the print dialog of the system or browser. When nothing here can print a PDF file, the caller
   * makes a picture of every page: `'pages'` to lay them out in this window and call `printWindow`, `'pictures'` to hand
   * them to `printPictures`.
   */
  print(bytes: Uint8Array): Promise<'done' | 'pages' | 'pictures'>;

  /** Prints one picture on each sheet; resolves when the dialog is closed and everything was sent to the printer. */
  printPictures?(pages: PagePicture[], jobName: string): Promise<void>;

  /** Opens the print dialog for what this window shows on paper; resolves when the dialog is closed. */
  printWindow(): Promise<void>;

  /**
   * Called for every file opened from outside the app (Explorer, installed-app file association, dropped on the desktop
   * window). `onError` gets the name of a file that could not be read.
   */
  onExternalFileOpen(
    callback: (file: OpenedFile) => void | Promise<void>,
    onError?: (fileName: string) => void
  ): () => void;

  /** Asks the user a yes/no question that must not be missed (e.g. discard unsaved changes). */
  confirm(message: string): Promise<boolean>;
}
