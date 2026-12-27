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

  it('downloads with the type that belongs to the extension', async () => {
    const { clicks, revoked } = stubBrowser();
    const createObjectURL = vi.spyOn(URL, 'createObjectURL');
    const result = await new BrowserPlatform().download(BYTES, 'p.png');
    expect(result).toEqual({ status: 'saved', how: 'download' });
    expect((createObjectURL.mock.calls[0][0] as Blob).type).toBe('image/png');
    expect(clicks).toEqual([{ href: 'blob:fake', download: 'p.png' }]);
    expect(revoked).toEqual(['blob:fake']);
  });

  it('asks the caller to lay the pages out when the print window is blocked', async () => {
    const { revoked } = stubBrowser({ open: () => null });
    expect(await new BrowserPlatform().print(BYTES)).toBe('pages');
    expect(revoked).toEqual(['blob:fake']);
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
  function stubTauri(
    invokeImpl: (
      cmd: string,
      args?: Record<string, unknown> | Uint8Array,
      options?: { headers: Record<string, string> }
    ) => Promise<unknown>
  ) {
    const invoke = vi.fn(invokeImpl);
    const events = new EventTarget();
    const addEventListener = vi.fn((name: string, fn: EventListener) => events.addEventListener(name, fn));
    const removeEventListener = vi.fn((name: string, fn: EventListener) =>
      events.removeEventListener(name, fn)
    );
    const dispatch = (name: string, detail?: unknown) =>
      events.dispatchEvent(Object.assign(new Event(name), { detail }));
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
      expect(invoke).toHaveBeenCalledWith('updater_enabled', undefined, undefined);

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
      expect(invoke).toHaveBeenCalledWith('check_for_update', undefined, undefined);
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
      expect(invoke).toHaveBeenCalledWith('install_update', undefined, undefined);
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

  const file = (name: string) => ({ name, fullPath: `/docs/${name}` });
  const content = (...bytes: number[]) => new Uint8Array(bytes).buffer;

  it('opens the files chosen in the native dialog and reads their content as raw bytes', async () => {
    const { invoke } = stubTauri(async (cmd) =>
      cmd === 'open_pdf_files' ? [file('contract.pdf')] : content(37, 80, 68, 70)
    );
    const files = await new TauriPlatform().openFiles();
    expect(invoke).toHaveBeenCalledWith('read_opened_file', { path: '/docs/contract.pdf' }, undefined);
    expect(files).toEqual([
      {
        name: 'contract.pdf',
        fullPath: '/docs/contract.pdf',
        bytes: new Uint8Array([37, 80, 68, 70]),
      },
    ]);
  });

  it('writes over the original, also when its path is not plain ASCII', async () => {
    const { invoke } = stubTauri(async () => undefined);
    const result = await new TauriPlatform().saveOverwrite(
      BYTES,
      { desktopFilePath: '/مستندات/عقد.pdf' },
      'عقد.pdf'
    );
    expect(result).toEqual({ status: 'saved', how: 'overwrite' });
    expect(invoke).toHaveBeenCalledWith('save_pdf_overwrite', BYTES, {
      headers: { 'x-namat-path': encodeURIComponent('/مستندات/عقد.pdf') },
    });
  });

  it('says that the original cannot be written, and does not open another dialog unasked', async () => {
    const { invoke } = stubTauri(async () => {
      throw new Error('read-only');
    });
    const source = { desktopFilePath: '/docs/locked.pdf' };
    expect(await new TauriPlatform().saveOverwrite(BYTES, source, 'locked.pdf')).toEqual({
      status: 'not-writable',
    });
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('asks for a place next to the document, for a copy and for a download', async () => {
    const { invoke } = stubTauri(async () => ({ status: 'saved', ...file('copy.png') }));
    const source = { desktopFilePath: '/docs/a.pdf' };
    const saved = { status: 'saved', how: 'picker', name: 'copy.png', fullPath: '/docs/copy.png' };
    expect(await new TauriPlatform().saveAs(BYTES, 'a.pdf', source)).toEqual(saved);
    expect(await new TauriPlatform().download(BYTES, 'page.png', source)).toEqual(saved);
    expect(await new TauriPlatform().saveOverwrite(BYTES, {}, 'new.pdf')).toEqual(saved);
    expect(invoke.mock.calls.map(([cmd, , options]) => [cmd, options?.headers['x-namat-name']])).toEqual([
      ['save_file_as', 'a.pdf'],
      ['save_file_as', 'page.png'],
      ['save_file_as', 'new.pdf'],
    ]);
  });

  it('reports a dismissed dialog as cancelled', async () => {
    stubTauri(async () => ({ status: 'cancelled' }));
    expect(await new TauriPlatform().saveAs(BYTES, 'a.pdf')).toEqual({ status: 'cancelled' });
  });

  it('receives files at the start and when more arrive, and names one that cannot be read', async () => {
    let queue = [file('first.pdf')];
    const { dispatch } = stubTauri(async (cmd, args) => {
      if (cmd === 'drain_pending_files') return queue.splice(0);
      if ((args as { path: string }).path.includes('gone')) throw new Error('no such file');
      return content(1);
    });
    const received: string[] = [];
    const unreadable: string[] = [];
    const stop = new TauriPlatform().onExternalFileOpen(
      (f) => void received.push(f.name),
      (name) => unreadable.push(name)
    );
    await vi.waitFor(() => expect(received).toEqual(['first.pdf']));

    queue = [file('gone.pdf'), file('second.pdf')];
    dispatch('namat:open-file');
    await vi.waitFor(() => expect(received).toEqual(['first.pdf', 'second.pdf']));
    expect(unreadable).toEqual(['gone.pdf']);
    stop();
  });

  it('keeps a file that arrives while the page re-subscribes', async () => {
    const queue = [file('double-clicked.pdf')];
    stubTauri(async (cmd) => (cmd === 'drain_pending_files' ? queue.splice(0) : content(1)));
    const platform = new TauriPlatform();
    const received: string[] = [];
    platform.onExternalFileOpen(() => void received.push('first subscriber'))(); // React's StrictMode does this
    platform.onExternalFileOpen((f) => void received.push(f.name));
    await vi.waitFor(() => expect(received).toEqual(['double-clicked.pdf']));
  });

  it('reopens a file of an earlier session from the disk, or says why it cannot', async () => {
    stubTauri(async (cmd, args) => {
      const path = (args as { path: string }).path;
      if (cmd === 'read_opened_file') return content(5);
      if (path.includes('moved')) throw new Error('no such file');
      return path.includes('never') ? null : file('a.pdf');
    });
    const { desktop } = new TauriPlatform();
    expect(await desktop.reopenFile('/docs/a.pdf')).toEqual({
      ...file('a.pdf'),
      bytes: new Uint8Array([5]),
    });
    expect(await desktop.reopenFile('/docs/moved.pdf')).toBe('missing');
    expect(await desktop.reopenFile('/docs/never-opened.pdf')).toBe('unknown');
  });

  it('answers the window at once when it asks to close, then lets the page decide', () => {
    const { invoke, dispatch } = stubTauri(async () => undefined);
    const { desktop } = new TauriPlatform();
    const asked = vi.fn();
    const stop = desktop.onCloseRequested(asked);
    dispatch('namat:close-requested');
    expect(asked).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('close_question_shown', undefined, undefined);
    expect(invoke).not.toHaveBeenCalledWith('close_window', undefined, undefined);
    stop();
    dispatch('namat:close-requested');
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('passes on what is dragged over the window', () => {
    const { dispatch } = stubTauri(async () => undefined);
    const states: string[] = [];
    new TauriPlatform().desktop.onFileDrag((state) => states.push(state));
    dispatch('namat:drag', 'over');
    dispatch('namat:drag', 'dropped');
    expect(states).toEqual(['over', 'dropped']);
  });

  it('asks the system how to print, and knows when the dialog of the web view is closed', async () => {
    const { invoke, dispatch } = stubTauri(async (cmd) => (cmd === 'print_pdf' ? 'pages' : undefined));
    expect(await new TauriPlatform().print(BYTES)).toBe('pages');
    expect(invoke).toHaveBeenCalledWith('print_pdf', BYTES, undefined);

    let closed = false;
    const printing = new TauriPlatform().printWindow().then(() => (closed = true));
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('print_window', undefined, undefined));
    await Promise.resolve();
    expect(closed).toBe(false);
    dispatch('afterprint');
    await printing;
  });

  it('hands pictures of the pages over in one block, with a list in front', async () => {
    const { invoke } = stubTauri(async () => undefined);
    await new TauriPlatform().printPictures(
      [
        { file: new Blob([Uint8Array.of(1, 2)]), width: 595, height: 842 },
        { file: new Blob([Uint8Array.of(3)]), width: 842, height: 595 },
      ],
      'تقرير.pdf'
    );
    const body = invoke.mock.calls[0][1] as unknown as Uint8Array;
    expect(invoke.mock.calls[0][0]).toBe('print_pictures');
    const length = new DataView(body.buffer).getUint32(0);
    expect(JSON.parse(new TextDecoder().decode(body.subarray(4, 4 + length)))).toEqual({
      jobName: 'تقرير.pdf',
      pages: [
        { width: 595, height: 842, length: 2 },
        { width: 842, height: 595, length: 1 },
      ],
    });
    expect(Array.from(body.subarray(4 + length))).toEqual([1, 2, 3]);
  });
});
