import type { FileSource, OpenedFile, PlatformAdapter, SaveResult, WritableFileHandle } from './types';
import { requestConfirm } from './confirmHost';

/** The parts of the File System Access API / PWA launch API this file uses (not in every TS lib). */
interface FsAccessWindow {
  showOpenFilePicker?: (options: unknown) => Promise<WritableFileHandle[]>;
  showSaveFilePicker?: (options: unknown) => Promise<WritableFileHandle>;
  launchQueue?: {
    setConsumer(consumer: (params: { files?: WritableFileHandle[] }) => void | Promise<void>): void;
  };
}

const PDF_TYPES = [{ description: 'PDF Document', accept: { 'application/pdf': ['.pdf'] } }];

const win = () => window as unknown as Window & FsAccessWindow;

const isAbort = (err: unknown) => (err as { name?: string } | null)?.name === 'AbortError';

/** The file on disk does not have the size we just wrote (disk full, sync client, AV software...). */
export class WriteVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WriteVerificationError';
  }
}

async function writeTo(handle: WritableFileHandle, bytes: Uint8Array): Promise<void> {
  // The browser stages writes in a temporary file and only swaps it in on close(), so a failure before
  // that leaves the original untouched.
  const writable = await handle.createWritable();
  await writable.write(bytes);
  await writable.close();

  // Read the size back. A mismatch must not be reported as "saved": the caller keeps the document
  // marked as having unsaved changes and shows an error instead.
  let written: File | undefined;
  try {
    written = await handle.getFile?.();
  } catch {
    return; // cannot read it back (e.g. permission): nothing to compare, trust the successful close()
  }
  if (written && written.size !== bytes.length) {
    throw new WriteVerificationError(
      `Wrote ${bytes.length} bytes but the file on disk has ${written.size} bytes`
    );
  }
}

const MIME_TYPES: Record<string, string> = { png: 'image/png', txt: 'text/plain;charset=utf-8' };

/** Triggers a browser download. The object URL is released right away. */
export function triggerDownload(content: Uint8Array, fileName: string): void {
  const type = MIME_TYPES[fileName.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/pdf';
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/** Opens the print dialog of this window. It resolves when the dialog is closed, where the browser says so. */
export function printThisWindow(open: () => void | Promise<void> = () => window.print()): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = () => {
      window.removeEventListener('afterprint', finish);
      resolve();
    };
    window.addEventListener('afterprint', finish);
    Promise.resolve()
      .then(open)
      .catch((err: unknown) => {
        window.removeEventListener('afterprint', finish);
        reject(err instanceof Error ? err : new Error(String(err)));
      });
  });
}

/** Browser and installed-PWA implementation. */
export class BrowserPlatform implements PlatformAdapter {
  readonly kind: PlatformAdapter['kind'] = 'browser';

  async openFiles(): Promise<OpenedFile[] | 'unsupported'> {
    const picker = win().showOpenFilePicker;
    if (!picker) return 'unsupported';
    try {
      const handles = await picker.call(window, { multiple: true, types: PDF_TYPES });
      const files: OpenedFile[] = [];
      for (const handle of handles ?? []) {
        const file = await handle.getFile?.();
        if (!file) continue;
        files.push({ bytes: new Uint8Array(await file.arrayBuffer()), name: file.name, handle });
      }
      return files;
    } catch (err) {
      if (isAbort(err)) return [];
      return 'unsupported'; // e.g. blocked by a permission policy: fall back to <input type=file>
    }
  }

  async saveOverwrite(bytes: Uint8Array, source: FileSource, fileName: string): Promise<SaveResult> {
    try {
      // Opened through the File System Access API: write straight back in place.
      if (source.fileHandle && typeof source.fileHandle.createWritable === 'function') {
        await writeTo(source.fileHandle, bytes);
        return { status: 'saved', how: 'overwrite' };
      }
      return await this.saveWithPickerOrDownload(bytes, fileName);
    } catch (err) {
      if (isAbort(err)) return { status: 'cancelled' };
      throw err;
    }
  }

  async saveAs(bytes: Uint8Array, fileName: string): Promise<SaveResult> {
    try {
      return await this.saveWithPickerOrDownload(bytes, fileName);
    } catch (err) {
      if (isAbort(err)) return { status: 'cancelled' };
      throw err;
    }
  }

  private async saveWithPickerOrDownload(bytes: Uint8Array, fileName: string): Promise<SaveResult> {
    const picker = win().showSaveFilePicker;
    if (picker) {
      const handle = await picker.call(window, {
        suggestedName: fileName || 'document.pdf',
        types: PDF_TYPES,
      });
      await writeTo(handle, bytes);
      return { status: 'saved', how: 'picker', name: handle.name, handle };
    }
    triggerDownload(bytes, fileName || 'document.pdf');
    return { status: 'saved', how: 'download' };
  }

  async download(content: Uint8Array, fileName: string): Promise<SaveResult> {
    triggerDownload(content, fileName);
    return { status: 'saved', how: 'download' };
  }

  canShareFiles(): boolean {
    if (typeof navigator === 'undefined' || typeof File === 'undefined') return false;
    const nav = navigator as Navigator & {
      canShare?: (data?: ShareData) => boolean;
      share?: (data?: ShareData) => Promise<void>;
    };
    if (typeof nav.share !== 'function' || typeof nav.canShare !== 'function') return false;
    try {
      const probe = new File([new Uint8Array([37, 80, 68, 70])], 'probe.pdf', {
        type: 'application/pdf',
      });
      return Boolean(nav.canShare({ files: [probe] }));
    } catch {
      return false;
    }
  }

  async shareFile(
    bytes: Uint8Array,
    fileName: string,
    title?: string
  ): Promise<'shared' | 'cancelled' | 'unsupported'> {
    if (!this.canShareFiles()) return 'unsupported';
    const safeName = (fileName || 'document.pdf').toLowerCase().endsWith('.pdf')
      ? fileName || 'document.pdf'
      : `${fileName}.pdf`;
    try {
      const file = new File([bytes], safeName, { type: 'application/pdf' });
      await navigator.share({ files: [file], title: title || safeName });
      return 'shared';
    } catch (err) {
      if (isAbort(err)) return 'cancelled';
      throw err;
    }
  }

  async print(bytes: Uint8Array): Promise<'done' | 'pages'> {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const printWindow = window.open(url, '_blank');
    if (!printWindow) {
      URL.revokeObjectURL(url); // popup blocked: nothing will ever use it
      return 'pages';
    }
    printWindow.addEventListener('load', () => {
      printWindow.print();
      URL.revokeObjectURL(url); // the document is already loaded in that window
    });
    return 'done';
  }

  printWindow(): Promise<void> {
    return printThisWindow();
  }

  /** Files opened through the installed PWA's file association (Windows/macOS/Android). */
  onExternalFileOpen(callback: (file: OpenedFile) => void | Promise<void>): () => void {
    const queue = win().launchQueue;
    if (!queue || typeof queue.setConsumer !== 'function') return () => {};
    let active = true;
    queue.setConsumer(async (params) => {
      for (const handle of params?.files ?? []) {
        try {
          const file = await handle.getFile?.();
          if (!file || !active) continue;
          await callback({ bytes: new Uint8Array(await file.arrayBuffer()), name: file.name, handle });
        } catch {
          // unreadable file: skip it
        }
      }
    });
    // The consumer cannot be removed; this only stops delivering to a callback that has been replaced.
    return () => {
      active = false;
    };
  }

  async confirm(message: string): Promise<boolean> {
    return requestConfirm(message);
  }
}

/** True when the web app is already running as an installed standalone PWA on iOS, Android, or Desktop. */
export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { standalone?: boolean }) : null;
  if (nav?.standalone === true) return true;
  return Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches);
}
