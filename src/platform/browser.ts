import type { FileSource, OpenedFile, PlatformAdapter, SaveResult, WritableFileHandle } from './types';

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

async function writeTo(handle: WritableFileHandle, bytes: Uint8Array): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(bytes);
  await writable.close();
}

/** Triggers a browser download. Object URLs are released right away; data URLs need no cleanup. */
export function triggerDownload(content: Uint8Array | string, fileName: string): void {
  const isDataUrl = typeof content === 'string';
  const url = isDataUrl ? content : URL.createObjectURL(new Blob([content], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  if (!isDataUrl) URL.revokeObjectURL(url);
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

  download(content: Uint8Array | string, fileName: string): void {
    triggerDownload(content, fileName);
  }

  print(bytes: Uint8Array): void {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const printWindow = window.open(url, '_blank');
    if (printWindow) {
      printWindow.addEventListener('load', () => {
        printWindow.print();
        URL.revokeObjectURL(url); // the document is already loaded in that window
      });
    } else {
      URL.revokeObjectURL(url); // popup blocked: nothing will ever use it
    }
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
    return window.confirm(message);
  }
}
