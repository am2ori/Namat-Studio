import type { EditingCommand } from '../services/shortcuts';
import { requestConfirm } from './confirmHost';
import { printThisWindow } from './browser';
import type {
  AppUpdateInfo,
  AppUpdater,
  DesktopShell,
  FileDragState,
  FileSource,
  OpenedFile,
  PagePicture,
  PlatformAdapter,
  SaveResult,
} from './types';

/** Minimal surface of Tauri v2's injected IPC bridge (`window.__TAURI_INTERNALS__`). */
export interface TauriInternals {
  /** Named arguments, or raw bytes with headers: bytes as named arguments would travel as a list of numbers. */
  invoke<T = unknown>(
    cmd: string,
    args?: Record<string, unknown> | Uint8Array,
    options?: { headers: Record<string, string> }
  ): Promise<T>;
}

interface TauriWindow {
  __TAURI_INTERNALS__?: TauriInternals;
}

/** A file the user pointed at. Its content is read with `read_opened_file`. */
interface TauriFileInfo {
  name: string;
  fullPath: string;
}

interface TauriSaveAsPayload {
  status: 'saved' | 'cancelled';
  name?: string | null;
  fullPath?: string | null;
}

const tauriWin = () =>
  typeof window !== 'undefined' ? (window as unknown as Window & TauriWindow) : undefined;

/** True when running inside the native Tauri v2 desktop window. */
export function isTauriRuntime(): boolean {
  return Boolean(tauriWin()?.__TAURI_INTERNALS__?.invoke);
}

const invokeTauri: TauriInternals['invoke'] = (cmd, args, options) => {
  const internals = tauriWin()?.__TAURI_INTERNALS__;
  if (!internals?.invoke) {
    return Promise.reject(new Error('Tauri runtime is not available'));
  }
  return internals.invoke(cmd, args, options);
};

const readBytes = async (path: string): Promise<Uint8Array> =>
  new Uint8Array(await invokeTauri<ArrayBuffer>('read_opened_file', { path }));

async function readFile(info: TauriFileInfo): Promise<OpenedFile> {
  return {
    bytes: await readBytes(info.fullPath),
    name: info.name || 'Document.pdf',
    fullPath: info.fullPath,
  };
}

/** Listens for an event that the Rust side sends to this window. */
function onShellEvent<T>(name: string, callback: (detail: T) => void): () => void {
  const listener = (event: Event) => callback((event as CustomEvent<T>).detail);
  window.addEventListener(name, listener);
  return () => window.removeEventListener(name, listener);
}

const isLinux = () => /Linux/.test(navigator.userAgent);

const desktop: DesktopShell = {
  setUnsavedChanges: (unsaved) => {
    void invokeTauri('set_unsaved_changes', { unsaved }).catch(() => {});
  },
  onCloseRequested: (callback) =>
    onShellEvent('namat:close-requested', () => {
      // Without this answer the window would treat the page as stuck and close at the next try.
      void invokeTauri('close_question_shown').catch(() => {});
      callback();
    }),
  closeWindow: () => invokeTauri<void>('close_window'),
  onFileDrag: (callback) => onShellEvent<FileDragState>('namat:drag', callback),
  get editText() {
    if (!isLinux()) return undefined;
    return (command: EditingCommand) => invokeTauri<void>('edit_text', { command });
  },
  get setFullscreen() {
    if (!isLinux()) return undefined;
    return (full: boolean) => invokeTauri<void>('set_fullscreen', { full });
  },
  openExternal: (url) => invokeTauri<void>('open_external', { url }),
  reopenFile: async (fullPath) => {
    let info: TauriFileInfo | null;
    try {
      info = await invokeTauri<TauriFileInfo | null>('reopen_known_file', { path: fullPath });
    } catch {
      return 'missing';
    }
    return info ? readFile(info) : 'unknown';
  },
  readAgain: readBytes,
  forgetFiles: async (paths) => {
    await invokeTauri<void>('forget_known_files', { paths });
  },
};

/**
 * Native desktop implementation backed by Tauri v2 (`src-tauri/`).
 *
 * All disk access goes through explicit Rust IPC commands restricted to user-selected
 * or OS-opened `.pdf` paths (no local HTTP server, no polling).
 */
export class TauriPlatform implements PlatformAdapter {
  readonly kind: PlatformAdapter['kind'] = 'tauri';

  readonly desktop = desktop;
  readonly files = desktop;

  /** Files that Rust handed over and nobody took yet. Rust gives each one only once. */
  private readonly arrived: TauriFileInfo[] = [];
  private receiver: {
    onFile: (file: OpenedFile) => void | Promise<void>;
    onError?: (fileName: string) => void;
  } | null = null;
  private delivering = false;

  /**
   * Updates run in Rust (`check_for_update`, `install_update`): the signature is verified there
   * against the public key baked into the build, never in the page.
   */
  readonly updates: AppUpdater = {
    isEnabled: async () => {
      try {
        return (await invokeTauri<boolean>('updater_enabled')) === true;
      } catch {
        return false;
      }
    },
    check: async () => (await invokeTauri<AppUpdateInfo | null>('check_for_update')) ?? null,
    install: async (onProgress) => {
      const stop = onShellEvent<{ downloaded?: number; total?: number | null }>(
        'namat:update-progress',
        (detail) => {
          if (typeof detail?.downloaded === 'number') onProgress(detail.downloaded, detail.total ?? null);
        }
      );
      try {
        await invokeTauri<void>('install_update');
      } finally {
        stop();
      }
    },
  };

  async openFiles(): Promise<OpenedFile[] | 'unsupported'> {
    const files = await invokeTauri<TauriFileInfo[]>('open_pdf_files');
    const opened: OpenedFile[] = [];
    for (const info of files ?? []) opened.push(await readFile(info));
    return opened;
  }

  async saveOverwrite(bytes: Uint8Array, source: FileSource, fileName: string): Promise<SaveResult> {
    if (!source.desktopFilePath) return this.saveAs(bytes, fileName, source);
    try {
      await invokeTauri<void>('save_pdf_overwrite', bytes, {
        headers: { 'x-namat-path': encodeURIComponent(source.desktopFilePath) },
      });
      return { status: 'saved', how: 'overwrite' };
    } catch (err) {
      console.warn('Could not write over the original file:', err);
      return { status: 'not-writable' };
    }
  }

  async saveAs(bytes: Uint8Array, fileName: string, source?: FileSource): Promise<SaveResult> {
    const res = await invokeTauri<TauriSaveAsPayload>('save_file_as', bytes, {
      headers: {
        'x-namat-name': encodeURIComponent(fileName || 'document.pdf'),
        'x-namat-near': encodeURIComponent(source?.desktopFilePath ?? ''),
      },
    });
    if (!res || res.status === 'cancelled') return { status: 'cancelled' };
    return {
      status: 'saved',
      how: 'picker',
      name: res.name || fileName,
      fullPath: res.fullPath ?? undefined,
    };
  }

  /** There is no download folder to drop files into unseen: the user says where to put them. */
  download(content: Uint8Array, fileName: string, source?: FileSource): Promise<SaveResult> {
    return this.saveAs(content, fileName, source);
  }

  canShareFiles(): boolean {
    return false;
  }

  async shareFile(): Promise<'shared' | 'cancelled' | 'unsupported'> {
    return 'unsupported';
  }

  /** A Mac prints the PDF itself, Linux takes pictures of the pages, and on Windows this window shows them on paper. */
  print(bytes: Uint8Array): Promise<'done' | 'pages' | 'pictures'> {
    return invokeTauri('print_pdf', bytes);
  }

  /** The command returns at once, and the web view says when the dialog is closed. */
  printWindow(): Promise<void> {
    return printThisWindow(() => invokeTauri<void>('print_window'));
  }

  /** Sends one block of bytes: the length of the list, the list as JSON, and the pictures one after the other. */
  async printPictures(pages: PagePicture[], jobName: string): Promise<void> {
    const list = new TextEncoder().encode(
      JSON.stringify({
        jobName,
        pages: pages.map(({ file, width, height }) => ({ width, height, length: file.size })),
      })
    );
    const start = new Uint8Array(4);
    new DataView(start.buffer).setUint32(0, list.length);
    const body = new Blob([start, list, ...pages.map((page) => page.file)]);
    await invokeTauri<void>('print_pictures', new Uint8Array(await body.arrayBuffer()));
  }

  /**
   * Receives `.pdf` files that come from outside the page: a double-click in the file manager (at the start or while
   * the app runs) and files dropped on the window. Rust queues the paths and sends `namat:open-file`.
   */
  onExternalFileOpen(
    callback: (file: OpenedFile) => void | Promise<void>,
    onError?: (fileName: string) => void
  ): () => void {
    const receiver = { onFile: callback, onError };
    this.receiver = receiver;
    const stop = onShellEvent('namat:open-file', () => void this.collect());
    void this.collect();
    return () => {
      stop();
      if (this.receiver === receiver) this.receiver = null;
    };
  }

  private async collect(): Promise<void> {
    try {
      const files = await invokeTauri<TauriFileInfo[]>('drain_pending_files');
      if (Array.isArray(files)) this.arrived.push(...files);
    } catch {
      // Ignore transient IPC errors during startup/teardown.
    }
    if (this.delivering) return; // the loop below also takes what arrives meanwhile
    this.delivering = true;
    while (this.receiver && this.arrived.length > 0) {
      const info = this.arrived.shift()!;
      try {
        await this.receiver.onFile(await readFile(info));
      } catch (err) {
        console.warn('Could not read a file:', err); // moved, deleted or not readable: go on with the next
        this.receiver?.onError?.(info.name);
      }
    }
    this.delivering = false;
  }

  async confirm(message: string): Promise<boolean> {
    return requestConfirm(message);
  }
}
