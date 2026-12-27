import type { Page } from '@playwright/test';

interface Call {
  cmd: string;
  args?: Record<string, unknown>;
  headers: Record<string, string>;
  body?: Buffer;
}

const nameOf = (path: string) => path.split(/[\\/]/).pop()!;

/**
 * Plays the Rust side of the desktop app (`src-tauri/src`) in a plain browser, with a disk, so that what the page does
 * with files, windows and links can be tested without the program. The disk lives in the test: it survives a reload,
 * which is a restart of the app here.
 */
export class FakeDesktop {
  readonly disk = new Map<string, Buffer>();
  readonly calls: Call[] = [];
  /** Files another program sent, waiting for the page. */
  pending: string[] = [];
  /** What the user picks in the next "open" dialogs. */
  picks: string[] = [];
  /** Where the user saves: gets the suggested name, null means "cancel". */
  saveTo: (suggestedName: string) => string | null = (name) => `/saved/${name}`;
  /** Writing over a file takes as long as this. */
  whileWriting: () => Promise<void> = async () => {};
  readonly readOnly = new Set<string>();
  /** Runs while the print dialog is "open". */
  whilePrinting: () => Promise<void> = async () => {};

  private readonly allowed = new Set<string>();
  private readonly known = new Set<string>();

  constructor(
    private readonly page: Page,
    private readonly system: 'Windows NT 10.0; Win64; x64' | 'X11; Linux x86_64'
  ) {}

  async install(): Promise<void> {
    await this.page.exposeFunction(
      '__fakeRust',
      async (cmd: string, args: Record<string, unknown>, headers: Record<string, string>, body?: string) => {
        const call: Call = { cmd, args, headers, body: body ? Buffer.from(body, 'base64') : undefined };
        this.calls.push(call);
        try {
          const value = await this.answer(call);
          return Buffer.isBuffer(value) ? { bytes: value.toString('base64') } : { value };
        } catch (err) {
          return { error: String(err) };
        }
      }
    );
    await this.page.addInitScript((system) => {
      const userAgent = navigator.userAgent.replace(/\(.*?\)/, `(${system})`);
      Object.defineProperty(navigator, 'userAgent', { get: () => userAgent });
      // `page.pdf()` sends this event too, while the print dialog is still "open".
      window.addEventListener('afterprint', (event) => {
        if (event.isTrusted) event.stopImmediatePropagation();
      });
      type Answer = { value?: unknown; bytes?: string; error?: string };
      const w = window as unknown as {
        __fakeRust: (cmd: string, args: unknown, headers: unknown, body?: string) => Promise<Answer>;
        __TAURI_INTERNALS__: unknown;
      };
      const toBase64 = (bytes: Uint8Array) => {
        let text = '';
        for (let i = 0; i < bytes.length; i += 0x8000)
          text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(text);
      };
      w.__TAURI_INTERNALS__ = {
        invoke: async (cmd: string, args?: unknown, options?: { headers?: Record<string, string> }) => {
          const raw = args instanceof Uint8Array;
          const answer = await w.__fakeRust(
            cmd,
            raw ? {} : (args ?? {}),
            options?.headers ?? {},
            raw ? toBase64(args) : undefined
          );
          if (answer.error !== undefined) throw answer.error;
          if (answer.bytes === undefined) return answer.value;
          return Uint8Array.from(atob(answer.bytes), (c) => c.charCodeAt(0)).buffer;
        },
      };
    }, this.system);
  }

  private info(path: string) {
    this.allowed.add(path);
    this.known.add(path);
    return { name: nameOf(path), fullPath: path };
  }

  private async answer({ cmd, args = {}, headers, body }: Call): Promise<unknown> {
    const path = decodeURIComponent(headers['x-namat-path'] ?? (args.path as string | undefined) ?? '');
    switch (cmd) {
      case 'drain_pending_files':
        return this.pending.splice(0).map((p) => this.info(p));
      case 'open_pdf_files':
        return this.picks.splice(0).map((p) => this.info(p));
      case 'read_opened_file': {
        const content = this.allowed.has(path) ? this.disk.get(path) : undefined;
        if (!content) throw new Error('cannot read');
        return content;
      }
      case 'reopen_known_file':
        if (!this.known.has(path)) return null;
        if (!this.disk.has(path)) throw new Error('no longer there');
        return this.info(path);
      case 'forget_known_files': {
        const paths = (args.paths as string[] | null) ?? [...this.known];
        paths.forEach((p) => this.known.delete(p));
        return null;
      }
      case 'save_pdf_overwrite':
        if (!this.allowed.has(path) || this.readOnly.has(path)) throw new Error('cannot write');
        await this.whileWriting();
        this.disk.set(path, body!);
        return null;
      case 'save_file_as': {
        const target = this.saveTo(decodeURIComponent(headers['x-namat-name']));
        if (!target) return { status: 'cancelled' };
        this.disk.set(target, body!);
        return { status: 'saved', ...this.info(target) };
      }
      case 'print_pdf':
        return 'pages'; // as on Windows
      case 'updater_enabled':
        return false;
      case 'print_window':
        void this.whilePrinting().then(() =>
          this.page.evaluate(() => window.dispatchEvent(new CustomEvent('afterprint')))
        );
        return null;
      default:
        return null;
    }
  }

  /** How often the page asked for `cmd`. */
  count(cmd: string): number {
    return this.calls.filter((c) => c.cmd === cmd).length;
  }

  last(cmd: string): Call | undefined {
    return this.calls.filter((c) => c.cmd === cmd).pop();
  }

  async send(event: string, detail?: unknown): Promise<void> {
    await this.page.evaluate(
      ([name, value]) => window.dispatchEvent(new CustomEvent(name as string, { detail: value })),
      [event, detail]
    );
  }

  /** A double-click in the file manager while the app runs, or a drop on the window. */
  async handOver(...paths: string[]): Promise<void> {
    this.pending.push(...paths);
    await this.send('namat:open-file');
  }

  /** The app ends without a word and is started again. */
  async restart(): Promise<void> {
    this.allowed.clear();
    await this.page.reload();
  }
}

/** Starts the app as the desktop program, with `files` on the disk; the ones in `open` were double-clicked. */
export async function startDesktop(
  page: Page,
  files: Record<string, Buffer> = {},
  open: string[] = Object.keys(files),
  { linux = false } = {}
): Promise<FakeDesktop> {
  const desktop = new FakeDesktop(page, linux ? 'X11; Linux x86_64' : 'Windows NT 10.0; Win64; x64');
  for (const [path, content] of Object.entries(files)) desktop.disk.set(path, content);
  desktop.pending = [...open];
  await desktop.install();
  await page.goto('/');
  return desktop;
}

/** What the letter keys of an Arabic (101) keyboard type, without and with Shift. */
const ARABIC: Record<string, [string, string]> = {
  A: ['ش', 'ِ'],
  B: ['لا', 'لآ'],
  F: ['ب', '['],
  G: ['ل', 'لأ'],
  L: ['م', '/'],
  N: ['ى', 'آ'],
  O: ['خ', '×'],
  P: ['ح', '؛'],
  R: ['ق', 'ٌ'],
  S: ['س', 'ٍ'],
  W: ['ص', 'ً'],
  Y: ['غ', 'إ'],
  Z: ['ئ', '~'],
};

/** Presses a letter key the way the system sends it while the Arabic keyboard is active. */
export async function pressArabic(
  page: Page,
  letter: string,
  { ctrl = true, shift = false }: { ctrl?: boolean; shift?: boolean } = {}
): Promise<void> {
  const client = await page.context().newCDPSession(page);
  const event = {
    key: ARABIC[letter][shift ? 1 : 0],
    code: `Key${letter}`,
    windowsVirtualKeyCode: letter.charCodeAt(0),
    modifiers: (ctrl ? 2 : 0) + (shift ? 8 : 0),
  };
  await client.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  await client.detach();
}
