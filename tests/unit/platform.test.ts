import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/services/desktopHost', () => ({
  hostFetch: vi.fn(),
  isDesktopHost: () => true,
}));

import { hostFetch } from '../../src/services/desktopHost';
import { BrowserPlatform, isStandalonePwa, WriteVerificationError } from '../../src/platform/browser';
import { DesktopHostPlatform, HOST_POLL_INTERVAL_MS } from '../../src/platform/desktopHost';
import { isTauriRuntime, TauriPlatform } from '../../src/platform/tauri';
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

  it('shares PDF files via Web Share API Level 2 and handles user cancellation', async () => {
    stubBrowser();
    vi.stubGlobal('navigator', {});
    expect(new BrowserPlatform().canShareFiles()).toBe(false);
    expect(await new BrowserPlatform().shareFile(BYTES, 'doc.pdf')).toBe('unsupported');

    const sharedCalls: ShareData[] = [];
    vi.stubGlobal('navigator', {
      canShare: (d?: ShareData) => Boolean(d?.files && d.files.length > 0),
      share: vi.fn(async (d: ShareData) => {
        sharedCalls.push(d);
      }),
    });
    expect(new BrowserPlatform().canShareFiles()).toBe(true);
    expect(await new BrowserPlatform().shareFile(BYTES, 'invoice', 'My Invoice')).toBe('shared');
    expect(sharedCalls).toHaveLength(1);
    expect(sharedCalls[0].files?.[0].name).toBe('invoice.pdf');
    expect(sharedCalls[0].title).toBe('My Invoice');

    vi.stubGlobal('navigator', {
      canShare: () => true,
      share: vi.fn(async () => {
        throw abort();
      }),
    });
    expect(await new BrowserPlatform().shareFile(BYTES, 'invoice.pdf')).toBe('cancelled');
  });

  it('detects standalone PWA mode on iOS and Android/Desktop', () => {
    stubBrowser();
    vi.stubGlobal('navigator', {});
    expect(isStandalonePwa()).toBe(false);

    vi.stubGlobal('navigator', { standalone: true });
    expect(isStandalonePwa()).toBe(true);

    vi.stubGlobal('navigator', {});
    stubBrowser({ matchMedia: (q: string) => ({ matches: q.includes('standalone') }) });
    expect(isStandalonePwa()).toBe(true);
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

describe('TauriPlatform', () => {
  function stubTauri(invokeImpl: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) {
    const invoke = vi.fn(invokeImpl);
    const listeners = new Map<string, Set<() => void>>();
    const addEventListener = vi.fn((event: string, fn: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    });
    const removeEventListener = vi.fn((event: string, fn: () => void) => {
      listeners.get(event)?.delete(fn);
    });
    const dispatch = (event: string) => {
      for (const fn of listeners.get(event) ?? []) fn();
    };
    stubBrowser({
      __TAURI_INTERNALS__: { invoke },
      addEventListener,
      removeEventListener,
    });
    return { invoke, dispatch, addEventListener, removeEventListener };
  }

  describe('updates', () => {
    it('asks Rust whether this build can update itself, and says no when the command is missing', async () => {
      const { invoke } = stubTauri(async (cmd) => (cmd === 'updater_enabled' ? true : null));
      expect(await new TauriPlatform().updates.isEnabled()).toBe(true);
      expect(invoke).toHaveBeenCalledWith('updater_enabled', undefined);

      stubTauri(async () => {
        throw new Error('unknown command');
      });
      expect(await new TauriPlatform().updates.isEnabled()).toBe(false);
      stubTauri(async () => 'yes');
      expect(await new TauriPlatform().updates.isEnabled()).toBe(false); // only a real `true` counts
    });

    it('returns the announced version, or null when the app is current', async () => {
      const info = { version: '2.2.0', currentVersion: '2.1.0', notes: 'n', date: null };
      stubTauri(async () => info);
      expect(await new TauriPlatform().updates.check()).toEqual(info);
      const { invoke } = stubTauri(async () => null);
      expect(await new TauriPlatform().updates.check()).toBeNull();
      expect(invoke).toHaveBeenCalledWith('check_for_update', undefined);
    });

    it('relays progress events while installing and stops listening afterwards', async () => {
      const { addEventListener, removeEventListener, invoke } = stubTauri(async () => {
        const listener = addEventListener.mock.calls.find(
          ([name]) => name === 'namat:update-progress'
        )?.[1] as (e: unknown) => void;
        listener({ detail: { downloaded: 50, total: 200 } });
        listener({ detail: { downloaded: 80, total: null } });
        listener({ detail: { oops: true } }); // not a progress event: ignored
      });
      const seen: [number, number | null][] = [];
      await new TauriPlatform().updates.install((downloaded, total) => seen.push([downloaded, total]));
      expect(invoke).toHaveBeenCalledWith('install_update', undefined);
      expect(seen).toEqual([
        [50, 200],
        [80, null],
      ]);
      expect(removeEventListener).toHaveBeenCalledWith('namat:update-progress', expect.any(Function));
    });

    it('stops listening and passes the error on when the install fails', async () => {
      const { removeEventListener } = stubTauri(async () => {
        throw 'signature mismatch';
      });
      await expect(new TauriPlatform().updates.install(() => {})).rejects.toBe('signature mismatch');
      expect(removeEventListener).toHaveBeenCalledWith('namat:update-progress', expect.any(Function));
    });

    it('is only offered by the native shell, not by the browser or the legacy host', () => {
      stubBrowser();
      expect(new BrowserPlatform().updates).toBeUndefined();
      expect(new DesktopHostPlatform().updates).toBeUndefined();
    });
  });

  it('detects the Tauri runtime via window.__TAURI_INTERNALS__', () => {
    stubBrowser();
    expect(isTauriRuntime()).toBe(false);
    stubTauri(async () => []);
    expect(isTauriRuntime()).toBe(true);
  });

  it('opens PDF files via native Tauri dialog', async () => {
    const { invoke } = stubTauri(async (cmd) => {
      if (cmd === 'open_pdf_files') {
        return [{ name: 'contract.pdf', fullPath: '/docs/contract.pdf', bytes: [37, 80, 68, 70] }];
      }
      return [];
    });
    const files = await new TauriPlatform().openFiles();
    expect(invoke).toHaveBeenCalledWith('open_pdf_files', undefined);
    expect(files).toEqual([
      {
        name: 'contract.pdf',
        fullPath: '/docs/contract.pdf',
        bytes: new Uint8Array([37, 80, 68, 70]),
      },
    ]);
  });

  it('overwrites an allowlisted path directly via save_pdf_overwrite', async () => {
    const { invoke } = stubTauri(async () => undefined);
    const result = await new TauriPlatform().saveOverwrite(
      BYTES,
      { desktopFilePath: '/docs/a.pdf' },
      'a.pdf'
    );
    expect(result).toEqual({ status: 'saved', how: 'overwrite' });
    expect(invoke).toHaveBeenCalledWith('save_pdf_overwrite', {
      path: '/docs/a.pdf',
      bytes: [1, 2, 3],
    });
  });

  it('falls back to save_pdf_as when overwrite fails or path is missing', async () => {
    const { invoke } = stubTauri(async (cmd) => {
      if (cmd === 'save_pdf_overwrite') throw new Error('not allowlisted');
      if (cmd === 'save_pdf_as') return { status: 'saved', name: 'copy.pdf', fullPath: '/docs/copy.pdf' };
      return null;
    });
    const result = await new TauriPlatform().saveOverwrite(
      BYTES,
      { desktopFilePath: '/forbidden.pdf' },
      'orig.pdf'
    );
    expect(result).toEqual({
      status: 'saved',
      how: 'picker',
      name: 'copy.pdf',
      fullPath: '/docs/copy.pdf',
    });
    expect(invoke).toHaveBeenCalledWith('save_pdf_as', {
      suggestedName: 'orig.pdf',
      bytes: [1, 2, 3],
    });
  });

  it('reports cancelled when save_pdf_as is dismissed', async () => {
    stubTauri(async () => ({ status: 'cancelled' }));
    expect(await new TauriPlatform().saveAs(BYTES, 'a.pdf')).toEqual({ status: 'cancelled' });
  });

  it('drains pending external files on startup and when namat:open-file fires', async () => {
    let queue: Array<{ name: string; fullPath: string; bytes: number[] }> = [
      { name: 'first.pdf', fullPath: '/first.pdf', bytes: [1, 2] },
    ];
    const { dispatch } = stubTauri(async (cmd) => {
      if (cmd === 'drain_pending_files') {
        const out = queue;
        queue = [];
        return out;
      }
      return [];
    });

    const received: string[] = [];
    const stop = new TauriPlatform().onExternalFileOpen((f) => {
      received.push(`${f.name}@${f.fullPath}`);
    });
    await vi.waitFor(() => expect(received).toEqual(['first.pdf@/first.pdf']));

    queue = [{ name: 'second.pdf', fullPath: '/second.pdf', bytes: [3, 4, 5] }];
    dispatch('namat:open-file');
    await vi.waitFor(() => expect(received).toEqual(['first.pdf@/first.pdf', 'second.pdf@/second.pdf']));

    stop();
  });
});
