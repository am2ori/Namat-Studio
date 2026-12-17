import { hostFetch } from '../services/desktopHost';
import { BrowserPlatform } from './browser';
import type { FileSource, OpenedFile, PlatformAdapter, SaveResult } from './types';

export const HOST_POLL_INTERVAL_MS = 900;

interface PendingFile {
  id: number;
  fileName: string;
  fullPath?: string;
}

/**
 * Windows desktop host (desktop-host/UtsPdfStudioHost.cs): the app runs in an Edge/Chrome app window
 * served from 127.0.0.1. On top of everything the browser can do, the host knows real disk paths:
 * it hands over files opened from Explorer and overwrites the original file directly.
 */
export class DesktopHostPlatform extends BrowserPlatform implements PlatformAdapter {
  readonly kind: PlatformAdapter['kind'] = 'desktop-host';

  /** Host file ids already delivered. Kept on the instance so re-subscribing never re-opens a file. */
  private readonly deliveredIds = new Set<number>();

  override async saveOverwrite(bytes: Uint8Array, source: FileSource, fileName: string): Promise<SaveResult> {
    if (source.desktopFilePath) {
      const res = await hostFetch(`/api/save-overwrite?path=${encodeURIComponent(source.desktopFilePath)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/pdf' },
        body: bytes,
      });
      if (res.ok) return { status: 'saved', how: 'overwrite' };
      // The host refused (e.g. the file is not one it opened): fall back to the browser behaviour.
    }
    return super.saveOverwrite(bytes, source, fileName);
  }

  override onExternalFileOpen(callback: (file: OpenedFile) => void | Promise<void>): () => void {
    const stopLaunchQueue = super.onExternalFileOpen(callback);
    let active = true;

    const poll = async () => {
      try {
        const res = await hostFetch(`/api/pending-files?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const files: PendingFile[] = await res.json();
        if (!Array.isArray(files)) return;

        for (const item of files) {
          if (!active) return;
          if (this.deliveredIds.has(item.id)) continue;
          this.deliveredIds.add(item.id);

          const bytesRes = await hostFetch(`/api/file-bytes?id=${item.id}&t=${Date.now()}`, {
            cache: 'no-store',
          });
          if (!bytesRes.ok) continue;
          const buffer = await bytesRes.arrayBuffer();
          if (active && buffer.byteLength > 0) {
            await callback({
              bytes: new Uint8Array(buffer),
              name: item.fileName || 'Document.pdf',
              fullPath: item.fullPath,
            });
          }
        }
      } catch {
        // host not reachable right now: try again on the next tick
      }
    };

    void poll();
    const timer = setInterval(poll, HOST_POLL_INTERVAL_MS);
    return () => {
      active = false;
      clearInterval(timer);
      stopLaunchQueue();
    };
  }
}
