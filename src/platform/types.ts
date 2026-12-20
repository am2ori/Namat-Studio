/**
 * Everything the app needs from the operating system / browser, behind one interface.
 *
 * The UI never touches `showSaveFilePicker`, the desktop host's HTTP API, `window.open` and the like
 * directly; it asks the platform. That keeps the UI free of environment checks, makes each
 * environment testable on its own, and is where a future native shell (Tauri/Electron) plugs in.
 */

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
  bytes: Uint8Array;
  name: string;
  /** Full path on disk (Tauri desktop app or legacy desktop host). */
  fullPath?: string;
  handle?: WritableFileHandle;
}

export type SaveResult =
  | { status: 'cancelled' }
  | {
      status: 'saved';
      /** overwrite = wrote back to the original; picker = user chose a file; download = browser download. */
      how: 'overwrite' | 'picker' | 'download';
      name?: string;
      /** New canonical path on disk when chosen via native desktop Save As (Tauri). */
      fullPath?: string;
      handle?: WritableFileHandle;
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

export interface PlatformAdapter {
  /**
   * - `browser`: web tab or installed mobile/desktop PWA
   * - `desktop-host`: legacy Windows local C# host
   * - `tauri`: Tauri v2 native desktop shell
   * - `mobile-native`: reserved for future App Store / Google Play native wrapper (Capacitor / Tauri Mobile)
   */
  readonly kind: 'browser' | 'desktop-host' | 'tauri' | 'mobile-native';

  /** Present only where the app can replace itself (the Tauri desktop shell). */
  readonly updates?: AppUpdater;

  /**
   * Shows the native "open" dialog. Resolves to the chosen files (empty when the user cancelled), or
   * `'unsupported'` when this environment has no such dialog and the caller should use <input type=file>.
   */
  openFiles(): Promise<OpenedFile[] | 'unsupported'>;

  /** Writes over the original file when it is known, otherwise asks where to save. */
  saveOverwrite(bytes: Uint8Array, source: FileSource, fileName: string): Promise<SaveResult>;

  /** Always asks for a new location/name. */
  saveAs(bytes: Uint8Array, fileName: string): Promise<SaveResult>;

  /** Hands a file to the user as a download. `content` is raw bytes or a data URL. */
  download(content: Uint8Array | string, fileName: string): void;

  /** True when the OS offers a native file Share Sheet (iOS/Android PWA or mobile-native app). */
  canShareFiles(): boolean;

  /** Opens the native OS Share Sheet (WhatsApp, Mail, AirDrop, Save to Files) for a PDF file. */
  shareFile(bytes: Uint8Array, fileName: string, title?: string): Promise<ShareResult>;

  /** Opens the print dialog for a PDF. */
  print(bytes: Uint8Array): void;

  /** Called for every file opened from outside the app (Explorer, installed-app file association). */
  onExternalFileOpen(callback: (file: OpenedFile) => void | Promise<void>): () => void;

  /** Asks the user a yes/no question that must not be missed (e.g. discard unsaved changes). */
  confirm(message: string): Promise<boolean>;
}
