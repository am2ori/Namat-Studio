/**
 * The Android and iPhone/iPad apps: `PlatformAdapter` on top of the native document plugin (`nativeDocument.ts`).
 * One implementation for both systems.
 */

import { opening } from '../services/opening';
import { fingerprintOfCopy, readPart, readWhole, type NativeContent } from '../services/nativeCopy';
import { requestConfirm } from './confirmHost';
import type { NativeDocument, NativeDocumentPlugin } from './nativeDocument';
import type {
  FileSource,
  KnownFiles,
  MobileShell,
  OpenedFile,
  PlatformAdapter,
  SaveResult,
  ShareResult,
} from './types';

/** The part of Capacitor's App plugin that the phones' "back" needs (only Android has it). */
interface AppBackPlugin {
  addListener(
    event: 'backButton',
    listener: () => void
  ): Promise<{ remove(): Promise<void> }> | { remove(): void };
  toggleBackButtonHandler(options: { enabled: boolean }): Promise<void>;
}

/** Capacitor's own part for the system's bars. It styles their icons anew after each change of the configuration. */
interface SystemBarsPlugin {
  setStyle(options: { style: 'DARK' | 'LIGHT' }): Promise<void>;
}

/** What the native bridge puts into the page. Present only inside the Android and iPhone/iPad apps. */
interface CapacitorWindow {
  Capacitor?: {
    getPlatform?: () => string;
    Plugins?: { NamatDocument?: NativeDocumentPlugin; App?: AppBackPlugin; SystemBars?: SystemBarsPlugin };
  };
}

const bridge = () =>
  typeof window === 'undefined' ? undefined : (window as unknown as CapacitorWindow).Capacitor;

const appPlugin = (): AppBackPlugin | undefined => bridge()?.Plugins?.App;

/**
 * On an iPhone and iPad a picker that takes several files opens none by a tap: each is ticked, then "Open" pressed.
 * Android's opens the one that is tapped, and takes several after a long press.
 */
const needsASecondPress = (): boolean => bridge()?.getPlatform?.() === 'ios';

export const nativeDocumentPlugin = (): NativeDocumentPlugin | undefined => bridge()?.Plugins?.NamatDocument;

/** Less than the 1 MB that one piece may be. */
const PIECE = 768 * 1024;

/**
 * Android, where its web view can carry bytes: a channel that takes a piece without Base64. A message is the stage's
 * name (36 letters) and then the piece; the answer is the name, a space and, when it failed, the code.
 */
interface StageChannel {
  postMessage(message: ArrayBuffer): void;
  onmessage: ((answer: { data: string }) => void) | null;
}
const BINARY_PIECE = 4 * 1024 * 1024;
const stageChannel = (): StageChannel | undefined =>
  typeof window === 'undefined' ? undefined : (window as { namatStage?: StageChannel }).namatStage;
/** Stage -> what waits for the answer to its piece. One piece of a stage is on the way at a time. */
const awaited = new Map<string, (code: string) => void>();

function sendPiece(channel: StageChannel, stage: string, piece: Uint8Array): Promise<void> {
  const message = new Uint8Array(stage.length + piece.length);
  for (let i = 0; i < stage.length; i++) message[i] = stage.charCodeAt(i);
  message.set(piece, stage.length);
  return new Promise((resolve, reject) => {
    awaited.set(stage, (code) => (code ? reject(Object.assign(new Error(code), { code })) : resolve()));
    channel.onmessage ??= ({ data }) => {
      const [name, code = ''] = data.split(' ');
      const answer = awaited.get(name);
      awaited.delete(name);
      answer?.(code);
    };
    channel.postMessage(message.buffer);
  });
}
const LEAVES_THE_APP = /^(?:https?|mailto|tel):/i;

const MIME_TYPES = {
  pdf: 'application/pdf',
  png: 'image/png',
  txt: 'text/plain',
} as const;

const mimeTypeOf = (fileName: string) =>
  MIME_TYPES[fileName.split('.').pop()?.toLowerCase() as keyof typeof MIME_TYPES] ?? MIME_TYPES.pdf;

function toBase64(bytes: Uint8Array): string {
  let text = '';
  // `fromCharCode` takes only so many arguments at once.
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(text);
}

type Arrival = { documents: NativeDocument[]; failed: string[] };

export class MobileNativePlatform implements PlatformAdapter {
  readonly kind: PlatformAdapter['kind'] = 'mobile-native';

  private readonly arrived: { document: NativeDocument; done: () => void }[] = [];
  private readonly unreadable: string[] = [];
  private receiver: {
    onFile: (file: OpenedFile) => void | Promise<void>;
    onError?: (fileName: string) => void;
  } | null = null;
  private listening: Promise<void> | null = null;
  private delivering = false;

  constructor(private readonly native: NativeDocumentPlugin) {
    this.openLinksOutside();
    // Until the interface says there is something to close, "back" is the system's: it leaves the app.
    this.setCanGoBack(false);
  }

  private setCanGoBack(can: boolean): void {
    appPlugin()
      ?.toggleBackButtonHandler({ enabled: can })
      .catch((err: unknown) => console.warn('Could not switch "back":', err));
  }

  readonly mobile: MobileShell = {
    onBack: (callback) => {
      const listening = appPlugin()?.addListener('backButton', () => callback());
      return () => void Promise.resolve(listening).then((handle) => handle?.remove());
    },
    setCanGoBack: (can) => this.setCanGoBack(can),
    openExternal: (url) => this.native.openExternal({ url }),
    pickImage: async () => {
      const answer = await this.native.pickImage();
      if (answer.status === 'cancelled') return null;
      const { name, url } = answer.picture;
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Could not read “${name}” (${response.status})`);
        return { bytes: new Uint8Array(await response.arrayBuffer()), name };
      } finally {
        await this.release(url);
      }
    },
    keep: (key, value) => this.native.keep({ key, value }),
    kept: async (key) => (await this.native.kept({ key })).value,
    // Android is told to leave the app out. An iPhone leaves out the app's own folders, the web view's only mostly.
    recentInBackup: bridge()?.getPlatform?.() === 'ios',
    setAppearance: async (dark) => {
      try {
        await this.native.setAppearance({ dark });
        // Told as well, or it would go back to the device's look when the screen is next turned.
        await bridge()?.Plugins?.SystemBars?.setStyle({ style: dark ? 'DARK' : 'LIGHT' });
      } catch (err) {
        console.warn('The bars of the system did not take the look of the page:', err);
      }
    },
    memory: async () => {
      try {
        return (await this.native.deviceMemory()).bytes;
      } catch (err) {
        console.warn('The device does not say how much memory it has:', err);
        return null;
      }
    },
    drafts: {
      keep: (id, meta, content) =>
        content
          ? this.withStageOf(content, (stage) => this.native.keepDraft({ stage, id, meta }))
          : this.native.keepDraft({ id, meta }),
      drop: (ids) => this.native.dropDrafts({ ids }),
      list: async () => (await this.native.drafts()).drafts.map(({ id, meta }) => ({ id, meta })),
      read: async (id) => {
        const draft = (await this.native.drafts()).drafts.find((d) => d.id === id);
        if (!draft) return undefined;
        const response = await fetch(draft.url);
        if (!response.ok) throw new Error(`Could not read a draft (${response.status})`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.length !== draft.size)
          throw new Error(`A draft of ${draft.size} bytes gave ${bytes.length}`);
        return bytes;
      },
    },
  };

  private async reached(ref: string): Promise<NativeDocument> {
    const answer = await this.native.reopen({ ref });
    if (answer.status === 'missing') throw new Error('The file cannot be reached any more');
    return answer.document;
  }

  readonly files: KnownFiles = {
    reopenFile: async (ref) => {
      const answer = await this.native.reopen({ ref });
      if (answer.status === 'missing') return 'missing';
      return this.read(answer.document);
    },
    readAgain: async (ref) => {
      const document = await this.reached(ref);
      try {
        return await readWhole((await this.read(document)).bytes as NativeContent);
      } finally {
        await this.release(document.url);
      }
    },
    fingerprintOf: async (ref) => {
      const { size, sha256, url } = await this.reached(ref);
      await this.release(url);
      return fingerprintOfCopy({ size, sha256 });
    },
    forgetFiles: (refs) => this.native.forget({ refs }),
  };

  /**
   * The copy the app made of a document, which the page reads in parts. It is released when nothing stands on it any
   * more (`services/nativeCopy`).
   */
  private async read({ ref, name, size, sha256, url, isLasting }: NativeDocument): Promise<OpenedFile> {
    try {
      // One byte says whether the copy can be read at all, so that a file that cannot be is named when it is opened.
      await readPart(url, 0, 1);
    } catch (err) {
      await this.release(url);
      // An empty file has no first byte: it goes on as what it is, and is said to be no PDF.
      if (size === 0) return { bytes: new Uint8Array(), name, fullPath: ref, lasting: isLasting };
      throw err;
    }
    const bytes = { url, byteLength: size, sha256, release: () => this.release(url) };
    return { bytes, name, fullPath: ref, lasting: isLasting };
  }

  /** A copy that stays behind is deleted at the next start, so a failure here loses nothing. */
  private async release(url: string): Promise<void> {
    await this.native
      .release({ url })
      .catch((err: unknown) => console.warn('Could not release a copy:', err));
  }

  async openFiles({ several = false } = {}): Promise<OpenedFile[] | 'unsupported'> {
    const mark = opening.mark();
    let answer: Arrival;
    try {
      answer = await this.native.pick({ multiple: several || !needsASecondPress() });
    } catch (err) {
      opening.withdraw(mark);
      throw err;
    }
    const { documents, failed } = answer;
    // Held before what was announced is let go of, so that nothing flickers between the two.
    const chosen = documents.map((document) => ({ document, done: opening.hold(document.name) }));
    opening.withdraw(mark);
    failed.forEach((name) => this.receiver?.onError?.(name));
    const opened: OpenedFile[] = [];
    for (const { document, done } of chosen) {
      try {
        const file = await this.read(document);
        // The receipt is given for a chosen document too, once it is on the screen: without it, it would be sent again
        // after any later end of the page, as it was when it was chosen.
        opening.handOn(file, () => {
          done();
          void this.giveReceipt(document.url);
        });
        opened.push(file);
      } catch (err) {
        done();
        console.warn('Could not read a file:', err);
        this.receiver?.onError?.(document.name);
        void this.giveReceipt(document.url);
      }
    }
    return opened;
  }

  /**
   * A stage with this content. Of a copy the native side has, it makes one by itself; where it cannot (an app without
   * that call yet, or the copy is gone) the content goes through the page.
   */
  private async withStageOf<T>(
    content: Uint8Array | NativeContent,
    job: (stage: string) => Promise<T>
  ): Promise<T> {
    if (content instanceof Uint8Array) return this.withStage(content, job);
    let stage: string;
    try {
      ({ stage } = await this.native.stageCopy({ url: content.url }));
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      if (code !== 'UNIMPLEMENTED' && code !== 'NO_COPY') throw err;
      return this.withStage(await readWhole(content), job);
    }
    try {
      return await job(stage);
    } finally {
      await this.drop(stage);
    }
  }

  private async drop(stage: string): Promise<void> {
    await this.native
      .dropStage({ stage })
      .catch((err: unknown) => console.warn('Could not drop a stage:', err));
  }

  private async fill(stage: string, bytes: Uint8Array): Promise<void> {
    const channel = stageChannel();
    const size = channel ? BINARY_PIECE : PIECE;
    for (let at = 0; at < bytes.length; at += size) {
      const piece = bytes.subarray(at, at + size);
      if (channel) await sendPiece(channel, stage, piece);
      else await this.native.appendStage({ stage, base64: toBase64(piece) });
    }
  }

  /** Hands the bytes to the native side as a stage, and drops the stage whatever happens. */
  private async withStage<T>(bytes: Uint8Array, job: (stage: string) => Promise<T>): Promise<T> {
    const { stage } = await this.native.beginStage({ size: bytes.length });
    try {
      await this.fill(stage, bytes);
      return await job(stage);
    } finally {
      await this.drop(stage);
    }
  }

  async saveOverwrite(bytes: Uint8Array, source: FileSource, fileName: string): Promise<SaveResult> {
    const ref = source.desktopFilePath;
    if (!ref) return this.saveAs(bytes, fileName);
    return this.withStage(bytes, async (stage): Promise<SaveResult> => {
      const answer = await this.native.overwrite({ stage, ref });
      if (answer.status === 'not-writable') return { status: 'not-writable' };
      await this.release(answer.document.url);
      return { status: 'saved', how: 'overwrite', lasting: answer.document.isLasting };
    });
  }

  async saveAs(bytes: Uint8Array, fileName: string): Promise<SaveResult> {
    const name = fileName || 'document.pdf';
    const mimeType = mimeTypeOf(name);
    return this.withStage(bytes, async (stage): Promise<SaveResult> => {
      const answer = await this.native.saveAs({ stage, name, mimeType });
      if (answer.status === 'cancelled') return { status: 'cancelled' };
      const { document } = answer;
      await this.release(document.url);
      return {
        status: 'saved',
        how: 'picker',
        name: document.name,
        // Only a PDF is a place the open document can be saved into again.
        fullPath: mimeType === MIME_TYPES.pdf ? document.ref : undefined,
        lasting: document.isLasting,
      };
    });
  }

  /** There is no download folder to drop files into unseen: the user says where to put them. */
  download(content: Uint8Array, fileName: string): Promise<SaveResult> {
    return this.saveAs(content, fileName);
  }

  canShareFiles(): boolean {
    return true;
  }

  async shareFile(bytes: Uint8Array, fileName: string): Promise<ShareResult> {
    const name = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
    return this.withStage(bytes, async (stage) => {
      return (await this.native.share({ stage, name, mimeType: MIME_TYPES.pdf })).status;
    });
  }

  /** The system prints the PDF itself. */
  async print(bytes: Uint8Array): Promise<'done'> {
    await this.withStage(bytes, (stage) => this.native.print({ stage, jobName: 'Namat PDF' }));
    return 'done';
  }

  /** Never asked for: `print` prints the PDF itself. */
  printWindow(): Promise<void> {
    return Promise.reject(new Error('This app prints the document itself'));
  }

  /**
   * Documents sent with "open with" or "share", and those chosen in a picker the system ended the app under. Those
   * that arrived before anybody listened wait on the native side; each comes once.
   */
  onExternalFileOpen(
    callback: (file: OpenedFile) => void | Promise<void>,
    onError?: (fileName: string) => void
  ): () => void {
    const receiver = { onFile: callback, onError };
    this.receiver = receiver;
    this.listening ??= this.listen();
    void this.listening.then(() => this.deliver());
    return () => {
      if (this.receiver === receiver) this.receiver = null;
    };
  }

  private async listen(): Promise<void> {
    let done = () => {};
    try {
      await this.native.addListener('documentComing', ({ name }) => opening.announce(name));
      // The listener first: what arrives after this comes as an event, what came before is waiting.
      await this.native.addListener('documentsArrived', (arrival) => {
        this.accept(arrival);
        opening.arrived(arrival.documents.length + arrival.failed.length);
        void this.deliver();
      });
      done = opening.hold('');
      this.accept(await this.native.takeWaiting());
    } catch (err) {
      console.warn('Could not ask for waiting documents:', err);
    } finally {
      done();
    }
  }

  private accept({ documents, failed }: Arrival): void {
    this.arrived.push(...documents.map((document) => ({ document, done: opening.hold(document.name) })));
    this.unreadable.push(...failed);
  }

  private async deliver(): Promise<void> {
    if (this.delivering) return; // the loop below also takes what arrives meanwhile
    this.delivering = true;
    while (this.receiver && (this.arrived.length > 0 || this.unreadable.length > 0)) {
      const name = this.unreadable.shift();
      if (name !== undefined) {
        this.receiver.onError?.(name);
        continue;
      }
      const { document, done } = this.arrived.shift()!;
      try {
        const file = await this.read(document);
        opening.handOn(file, done);
        await this.receiver.onFile(file);
      } catch (err) {
        done();
        console.warn('Could not read a file:', err);
        this.receiver?.onError?.(document.name);
      }
      // Shown, or the person was told that it cannot be.
      await this.giveReceipt(document.url);
    }
    this.delivering = false;
  }

  private async giveReceipt(url: string): Promise<void> {
    await this.native
      .received({ url })
      .catch((err: unknown) => console.warn('Could not confirm a document:', err));
  }

  /** Links of the app and of documents open in the user's browser, never inside the app. */
  private openLinksOutside(): void {
    if (typeof document === 'undefined') return;
    const open = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(link instanceof HTMLAnchorElement) || !LEAVES_THE_APP.test(link.href)) return;
      event.preventDefault();
      this.native.openExternal({ url: link.href }).catch(async () => {
        // Loaded only now: the store reads the browser's storage as soon as it is imported.
        const { showToast, useUiStore } = await import('../state/uiStore');
        const ar = useUiStore.getState().lang === 'ar';
        showToast(ar ? `تعذر فتح الرابط ${link.href}` : `Could not open ${link.href}`, 'problem');
      });
    };
    // In the capture phase: dialogs keep clicks to themselves.
    document.addEventListener('click', open, true);
    document.addEventListener('auxclick', open, true);
  }

  async confirm(message: string): Promise<boolean> {
    return requestConfirm(message);
  }
}
