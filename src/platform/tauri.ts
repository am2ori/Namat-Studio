import { requestConfirm } from './confirmHost';
import { triggerDownload } from './browser';
import type { AppUpdateInfo, AppUpdater, FileSource, OpenedFile, PlatformAdapter, SaveResult } from './types';

/** Minimal surface of Tauri v2's injected IPC bridge (`window.__TAURI_INTERNALS__`). */
export interface TauriInternals {
  invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T>;
}

interface TauriWindow {
  __TAURI_INTERNALS__?: TauriInternals;
}

interface TauriFilePayload {
  name: string;
  fullPath: string;
  bytes: number[];
}

interface TauriSaveAsPayload {
  status: 'saved' | 'cancelled';
  name?: string;
  fullPath?: string;
}

const tauriWin = () =>
  typeof window !== 'undefined' ? (window as unknown as Window & TauriWindow) : undefined;

/** True when running inside the native Tauri v2 desktop window. */
export function isTauriRuntime(): boolean {
  return Boolean(tauriWin()?.__TAURI_INTERNALS__?.invoke);
}

function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const internals = tauriWin()?.__TAURI_INTERNALS__;
  if (!internals?.invoke) {
    return Promise.reject(new Error('Tauri runtime is not available'));
  }
  return internals.invoke<T>(cmd, args);
}

function toOpenedFile(payload: TauriFilePayload): OpenedFile {
  return {
    bytes: new Uint8Array(payload.bytes),
    name: payload.name || 'Document.pdf',
    fullPath: payload.fullPath,
  };
}

/**
 * Native desktop implementation backed by Tauri v2 (`src-tauri/`).
 *
 * All disk access goes through explicit Rust IPC commands restricted to user-selected
 * or OS-opened `.pdf` paths (no local HTTP server, no polling).
 */
export class TauriPlatform implements PlatformAdapter {
  readonly kind: PlatformAdapter['kind'] = 'tauri';

  /** Paths already delivered to `onExternalFileOpen`, avoiding duplicates across re-subscriptions. */
  private readonly deliveredKeys = new Set<string>();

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
      const listener = (event: Event) => {
        const detail = (event as CustomEvent<{ downloaded?: number; total?: number | null }>).detail;
        if (detail && typeof detail.downloaded === 'number')
          onProgress(detail.downloaded, detail.total ?? null);
      };
      window.addEventListener('namat:update-progress', listener);
      try {
        await invokeTauri<void>('install_update');
      } finally {
        window.removeEventListener('namat:update-progress', listener);
      }
    },
  };

  async openFiles(): Promise<OpenedFile[] | 'unsupported'> {
    const files = await invokeTauri<TauriFilePayload[]>('open_pdf_files');
    if (!Array.isArray(files)) return [];
    return files.map(toOpenedFile);
  }

  async saveOverwrite(bytes: Uint8Array, source: FileSource, fileName: string): Promise<SaveResult> {
    if (source.desktopFilePath) {
      try {
        await invokeTauri<void>('save_pdf_overwrite', {
          path: source.desktopFilePath,
          bytes: Array.from(bytes),
        });
        return { status: 'saved', how: 'overwrite' };
      } catch {
        // Path was not allowlisted or no longer writable: fall back to native Save As dialog.
      }
    }
    return this.saveAs(bytes, fileName);
  }

  async saveAs(bytes: Uint8Array, fileName: string): Promise<SaveResult> {
    const res = await invokeTauri<TauriSaveAsPayload>('save_pdf_as', {
      suggestedName: fileName || 'document.pdf',
      bytes: Array.from(bytes),
    });
    if (!res || res.status === 'cancelled') {
      return { status: 'cancelled' };
    }
    return { status: 'saved', how: 'picker', name: res.name || fileName, fullPath: res.fullPath };
  }

  download(content: Uint8Array | string, fileName: string): void {
    if (typeof content === 'string') {
      triggerDownload(content, fileName);
      return;
    }
    void this.saveAs(content, fileName).catch(() => {
      triggerDownload(content, fileName);
    });
  }

  canShareFiles(): boolean {
    return false;
  }

  async shareFile(): Promise<'shared' | 'cancelled' | 'unsupported'> {
    return 'unsupported';
  }

  print(bytes: Uint8Array): void {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const printWindow = window.open(url, '_blank');
    if (printWindow) {
      printWindow.addEventListener('load', () => {
        printWindow.print();
        URL.revokeObjectURL(url);
      });
    } else {
      URL.revokeObjectURL(url);
      window.print();
    }
  }

  /**
   * Receives `.pdf` files passed via OS file association (double-click on cold start or
   * single-instance second launch). Rust queues paths and dispatches `namat:open-file` on `window`.
   */
  onExternalFileOpen(callback: (file: OpenedFile) => void | Promise<void>): () => void {
    let active = true;

    const drain = async () => {
      try {
        const pending = await invokeTauri<TauriFilePayload[]>('drain_pending_files');
        if (!Array.isArray(pending)) return;
        for (const item of pending) {
          if (!active) return;
          const key = `${item.fullPath}::${item.bytes.length}`;
          if (this.deliveredKeys.has(key)) continue;
          this.deliveredKeys.add(key);
          if (item.bytes.length > 0) {
            await callback(toOpenedFile(item));
          }
        }
      } catch {
        // Ignore transient IPC errors during startup/teardown.
      }
    };

    const onEvent = () => {
      void drain();
    };

    window.addEventListener('namat:open-file', onEvent);
    void drain();

    return () => {
      active = false;
      window.removeEventListener('namat:open-file', onEvent);
    };
  }

  async confirm(message: string): Promise<boolean> {
    return requestConfirm(message);
  }
}
