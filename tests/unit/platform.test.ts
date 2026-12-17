import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/services/desktopHost', () => ({
  hostFetch: vi.fn(),
  isDesktopHost: () => true,
}));

import { hostFetch } from '../../src/services/desktopHost';
import { BrowserPlatform, WriteVerificationError } from '../../src/platform/browser';
import { DesktopHostPlatform, HOST_POLL_INTERVAL_MS } from '../../src/platform/desktopHost';
import type { WritableFileHandle } from '../../src/platform/types';

const BYTES = new Uint8Array([1, 2, 3]);

function fakeHandle(name = 'a.pdf') {
  const writes: Uint8Array[] = [];
  const handle: WritableFileHandle = {
    name,
    createWritable: async () => ({
      write: async (d) => void writes.push(d),
      close: async () => {},
    }),
    getFile: async () => new File([BYTES], name, { type: 'application/pdf' }),
  };
  return { handle, writes };
}

/** A minimal browser: only what the platform code touches. */
function stubBrowser(extra: Record<string, unknown> = {}) {
  const clicks: Array<{ href: string; download: string }> = [];
  const revoked: string[] = [];
  vi.stubGlobal('window', { confirm: vi.fn(() => true), open: vi.fn(), ...extra });
  vi.stubGlobal('document', {
    createElement: () => {
      const a = {
        href: '',
        download: '',
        click() {
          clicks.push({ href: a.href, download: a.download });
        },
      };
      return a;
    },
  });
  vi.stubGlobal('URL', {
    createObjectURL: () => 'blob:fake',
    revokeObjectURL: (u: string) => void revoked.push(u),
  });
  return { clicks, revoked };
}

const abort = () => Object.assign(new Error('cancelled'), { name: 'AbortError' });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.mocked(hostFetch).mockReset();
});

describe('BrowserPlatform', () => {
  it('writes straight back into a known file handle', async () => {
    const picker = vi.fn();
    stubBrowser({ showSaveFilePicker: picker });
    const { handle, writes } = fakeHandle();
    const result = await new BrowserPlatform().saveOverwrite(BYTES, { fileHandle: handle }, 'a.pdf');
    expect(result).toEqual({ status: 'saved', how: 'overwrite' });
    expect(writes).toEqual([BYTES]);
    expect(picker).not.toHaveBeenCalled();
  });

  it('refuses to report "saved" when the file on disk has a different size than what was written', async () => {
    stubBrowser();
    const writes: Uint8Array[] = [];
    const handle: WritableFileHandle = {
      name: 'a.pdf',
      createWritable: async () => ({ write: async (d) => void writes.push(d), close: async () => {} }),
      getFile: async () => new File([new Uint8Array([1])], 'a.pdf'), // only 1 byte made it to disk
    };
    await expect(new BrowserPlatform().saveOverwrite(BYTES, { fileHandle: handle }, 'a.pdf')).rejects.toThrow(
      WriteVerificationError
    );
  });

  it('still saves when the handle cannot be read back (no getFile, or getFile fails)', async () => {
    stubBrowser();
    const base = {
      name: 'a.pdf',
      createWritable: async () => ({ write: async () => {}, close: async () => {} }),
    };
    const noGetFile: WritableFileHandle = base;
    const failingGetFile: WritableFileHandle = {
      ...base,
      getFile: async () => {
        throw new Error('NotAllowedError');
      },
    };
    for (const handle of [noGetFile, failingGetFile]) {
      expect(await new BrowserPlatform().saveOverwrite(BYTES, { fileHandle: handle }, 'a.pdf')).toEqual({
        status: 'saved',
        how: 'overwrite',
      });
    }
  });

  it('asks where to save when the original is unknown, and returns the new handle', async () => {
    const { handle, writes } = fakeHandle('chosen.pdf');
    const picker = vi.fn(async () => handle);
    stubBrowser({ showSaveFilePicker: picker });
    const result = await new BrowserPlatform().saveOverwrite(BYTES, {}, 'orig.pdf');
    expect(picker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: 'orig.pdf' }));
    expect(result).toEqual({ status: 'saved', how: 'picker', name: 'chosen.pdf', handle });
    expect(writes).toEqual([BYTES]);
  });

  it('reports a cancelled picker as cancelled, not as an error', async () => {
    stubBrowser({
      showSaveFilePicker: vi.fn(async () => {
        throw abort();
      }),
    });
    expect(await new BrowserPlatform().saveAs(BYTES, 'a.pdf')).toEqual({ status: 'cancelled' });
  });

  it('lets real write errors reach the caller', async () => {
    stubBrowser({
      showSaveFilePicker: vi.fn(async () => {
        throw new Error('disk full');
      }),
    });
    await expect(new BrowserPlatform().saveAs(BYTES, 'a.pdf')).rejects.toThrow('disk full');
  });

  it('falls back to a download with the original name when there is no picker', async () => {
    const { clicks, revoked } = stubBrowser();
    const result = await new BrowserPlatform().saveAs(BYTES, 'report.pdf');
    expect(result).toEqual({ status: 'saved', how: 'download' });
    expect(clicks).toEqual([{ href: 'blob:fake', download: 'report.pdf' }]);
    expect(revoked).toEqual(['blob:fake']);
  });

  it('downloads a data URL without creating or revoking an object URL', () => {
    const { clicks, revoked } = stubBrowser();
    new BrowserPlatform().download('data:image/png;base64,AAA', 'p.png');
    expect(clicks).toEqual([{ href: 'data:image/png;base64,AAA', download: 'p.png' }]);
    expect(revoked).toEqual([]);
  });

  it('opens files through the native dialog and keeps their handles', async () => {
    const { handle } = fakeHandle('x.pdf');
    stubBrowser({ showOpenFilePicker: vi.fn(async () => [handle]) });
    const opened = await new BrowserPlatform().openFiles();
    expect(opened).toEqual([{ bytes: BYTES, name: 'x.pdf', handle }]);
  });

  it('says "unsupported" without a native dialog, and [] when the user cancels', async () => {
    stubBrowser();
    expect(await new BrowserPlatform().openFiles()).toBe('unsupported');
    stubBrowser({
      showOpenFilePicker: vi.fn(async () => {
        throw abort();
      }),
    });
    expect(await new BrowserPlatform().openFiles()).toEqual([]);
  });

  it('delivers files from the PWA launch queue', async () => {
    const { handle } = fakeHandle('launched.pdf');
    let consumer: ((p: { files: WritableFileHandle[] }) => Promise<void>) | undefined;
    stubBrowser({ launchQueue: { setConsumer: (c: typeof consumer) => (consumer = c) } });
    const received: string[] = [];
    new BrowserPlatform().onExternalFileOpen((f) => void received.push(f.name));
    await consumer!({ files: [handle] });
    expect(received).toEqual(['launched.pdf']);
  });
});

describe('DesktopHostPlatform', () => {
  const ok = (body: unknown = {}) =>
    ({
      ok: true,
      json: async () => body,
      arrayBuffer: async () => new Uint8Array([9, 9]).buffer,
    }) as Response;

  beforeEach(() => stubBrowser());

  it('overwrites the original through the host using its disk path', async () => {
    vi.mocked(hostFetch).mockResolvedValue(ok());
    const result = await new DesktopHostPlatform().saveOverwrite(
      BYTES,
      { desktopFilePath: 'C:\\docs\\a b.pdf' },
      'a b.pdf'
    );
    expect(result).toEqual({ status: 'saved', how: 'overwrite' });
    const [url, init] = vi.mocked(hostFetch).mock.calls[0];
    expect(url).toBe('/api/save-overwrite?path=C%3A%5Cdocs%5Ca%20b.pdf');
    expect(init?.method).toBe('POST');
  });

  it('falls back to the browser behaviour when the host refuses', async () => {
    vi.mocked(hostFetch).mockResolvedValue({ ok: false } as Response);
    const { handle, writes } = fakeHandle();
    const result = await new DesktopHostPlatform().saveOverwrite(
      BYTES,
      { desktopFilePath: 'C:\\x.pdf', fileHandle: handle },
      'x.pdf'
    );
    expect(result).toEqual({ status: 'saved', how: 'overwrite' });
    expect(writes).toEqual([BYTES]);
  });

  it('delivers each file opened from Explorer once, even across re-subscriptions', async () => {
    vi.useFakeTimers();
    vi.mocked(hostFetch).mockImplementation(async (path: string) =>
      path.startsWith('/api/pending-files') ? ok([{ id: 7, fileName: 'e.pdf', fullPath: 'C:\\e.pdf' }]) : ok()
    );
    const platform = new DesktopHostPlatform();
    const received: Array<[string, string | undefined]> = [];
    const cb = (f: { name: string; fullPath?: string }) => void received.push([f.name, f.fullPath]);

    const stop1 = platform.onExternalFileOpen(cb);
    await vi.advanceTimersByTimeAsync(HOST_POLL_INTERVAL_MS * 3);
    stop1();
    const stop2 = platform.onExternalFileOpen(cb); // e.g. React re-runs the effect
    await vi.advanceTimersByTimeAsync(HOST_POLL_INTERVAL_MS * 3);
    stop2();

    expect(received).toEqual([['e.pdf', 'C:\\e.pdf']]);
  });

  it('stops polling once unsubscribed, and survives an unreachable host', async () => {
    vi.useFakeTimers();
    vi.mocked(hostFetch).mockRejectedValue(new Error('down'));
    const stop = new DesktopHostPlatform().onExternalFileOpen(() => {});
    await vi.advanceTimersByTimeAsync(HOST_POLL_INTERVAL_MS * 2);
    const calls = vi.mocked(hostFetch).mock.calls.length;
    stop();
    await vi.advanceTimersByTimeAsync(HOST_POLL_INTERVAL_MS * 5);
    expect(vi.mocked(hostFetch).mock.calls.length).toBe(calls);
  });
});
