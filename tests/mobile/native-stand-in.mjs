/* global window -- the part that is put into the page */
// A stand-in for the native part of the apps (`src/platform/nativeDocument.ts`), put into the page before it loads, so
// that tests and pictures run the page that ships, through `mobileNative.ts`. The "phone" lives here, outside the page:
// what was picked, saved, shared and printed, and what goes wrong when a test asks for it.

import { createHash } from 'node:crypto';

export async function installNative(page) {
  const documents = new Map(); // ref -> { name, bytes, canOverwrite, isLasting }
  const copies = new Map(); // what the page reads: id -> bytes
  const stages = new Map();
  let count = 0;

  const phone = {
    /** What the next picker hands over: `{ name, bytes, canOverwrite?, isLasting? }`. Empty: the person goes back. */
    next: [],
    /** Names of chosen files that cannot be read, handed over by the next picker. */
    nextFailed: [],
    /** What the picture picker hands over: `{ name, bytes }`. Null: the person goes back. */
    picture: null,
    /** The drafts of unsaved work: id -> { meta, bytes, changedAt }. */
    drafts: new Map(),
    /** What `keep` was given. */
    kept: new Map(),
    /** The memory the device says it has, in bytes. */
    memory: 8 * 1024 ** 3,
    /** What the page said about "back". */
    canGoBack: true,
    /** The system's "back" (Android): reaches the page only while it said it has something to close. */
    async back() {
      if (!phone.canGoBack) return false;
      await page.evaluate(() => window.__back());
      return true;
    },
    /** Documents that arrived before the page listened ("open with" that started the app). */
    waiting: [],
    saved: [],
    shared: [],
    printed: [],
    opened: [],
    /** Refs whose document is gone. */
    missing: new Set(),
    /** method -> error code, or 'cancelled' / 'not-writable'. Used until removed. */
    faults: {},
    /** method -> a promise: the answer waits for it, as a slow cloud does. */
    holds: {},
    /** A promise: what the page reads of a copy, past the first byte, waits for it, as a large file does. */
    holdReads: null,
    /** method -> a promise: the work is done, and the answer waits for it. */
    answers: {},
    /** The names of the calls the page made. */
    calls: [],
    /** What an unconfirmed save handed over: it is in the file once `arrive` is called. */
    late: null,
    arrive() {
      documents.get(phone.late.ref).bytes = phone.late.bytes;
    },
    /** Someone else writes the document that was opened first. */
    changeElsewhere(bytes) {
      documents.values().next().value.bytes = bytes;
    },
    /** Milliseconds that the answer to a read of a whole copy takes. */
    slowWhole: 0,
    /** Copies can no longer be read. */
    gone: false,
    /** The same, once this many bytes were read in parts. */
    goneAfter: Infinity,
    /** How copies were read: whole, or in parts. */
    reads: { whole: 0, parts: 0, bytes: 0 },
    /** Pieces of documents that the page handed over. */
    appended: 0,
    /** Copies the page still holds. */
    held: () => copies.size,
    /** The process that drew the page was ended and the page loads anew: the app deletes the copies it had. */
    async newPage() {
      // The old page is gone first: nothing of it still reads when its copies go.
      const address = page.url();
      await page.route('**/__away', (route) => route.fulfill({ contentType: 'text/html', body: '<p></p>' }));
      await page.goto('/__away');
      for (const id of copies.keys()) if (!owed.has(`/__native/${id}`)) copies.delete(id);
      await page.goto(address);
    },
    /** The native side begins to take a document in. */
    async coming(name) {
      await page.evaluate((n) => window.__coming(n), name);
    },
    /** A document sent to the app while it runs. */
    async send(files, failed = []) {
      const arrived = { documents: files.map(given), failed };
      await page.evaluate((a) => window.__arrive(a), arrived);
    },
  };

  const keep = ({ name, bytes, canOverwrite = true, again = false, isLasting = true }) => {
    // `again`: the document that was chosen before, not another one of the same name.
    const before = again && [...documents].find(([, document]) => document.name === name);
    if (before) return before[0];
    const ref = `ref:${++count}:${name}`;
    documents.set(ref, { name, bytes, canOverwrite, isLasting });
    return ref;
  };
  const handOver = (ref) => {
    const { name, bytes, canOverwrite, isLasting } = documents.get(ref);
    const id = String(++count);
    copies.set(id, bytes);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    return { ref, name, size: bytes.length, sha256, url: `/__native/${id}`, canOverwrite, isLasting };
  };
  /** Documents the page has given no receipt for (`received`): url -> document. A page that starts anew gets them again. */
  const owed = new Map();
  const released = new Set();
  const given = (file) => {
    const document = handOver(keep(file));
    owed.set(document.url, document);
    return document;
  };
  const bytesOf = (stage) => Buffer.concat(stages.get(stage));

  const methods = {
    pick: () => {
      const files = phone.next;
      const failed = phone.nextFailed;
      phone.next = [];
      phone.nextFailed = [];
      return { documents: files.map(given), failed };
    },
    pickImage: () => {
      if (!phone.picture) return { status: 'cancelled' };
      const id = String(++count);
      copies.set(id, phone.picture.bytes);
      return {
        status: 'chosen',
        picture: { name: phone.picture.name, url: `/__native/${id}` },
      };
    },
    takeWaiting: () => {
      const files = phone.waiting;
      phone.waiting = [];
      const again = [...owed.values()];
      owed.clear(); // once more at most
      return { documents: [...again, ...files.map(given)], failed: [] };
    },
    reopen: ({ ref }) =>
      !documents.get(ref)?.isLasting || phone.missing.has(ref)
        ? { status: 'missing' }
        : { status: 'opened', document: handOver(ref) },
    forget: () => undefined,
    deviceMemory: () => ({ bytes: phone.memory }),
    setAppearance: ({ dark }) => {
      phone.dark = dark;
    },
    received: ({ url }) => {
      owed.delete(url);
      if (released.delete(url)) copies.delete(url.split('/').pop());
    },
    release: ({ url }) => void (owed.has(url) ? released.add(url) : copies.delete(url.split('/').pop())),
    beginStage: () => {
      const stage = `stage:${++count}`;
      stages.set(stage, []);
      return { stage };
    },
    appendStage: ({ stage, base64 }) => {
      phone.appended += 1;
      stages.get(stage).push(Buffer.from(base64, 'base64'));
    },
    stageCopy: ({ url }) => {
      const body = copies.get(url.split('/').pop());
      if (!body) throw Object.assign(new Error('NO_COPY'), { code: 'NO_COPY' });
      const stage = `stage:${++count}`;
      stages.set(stage, [body]);
      return { stage };
    },
    dropStage: ({ stage }) => void stages.delete(stage),
    overwrite: ({ stage, ref }) => {
      const document = documents.get(ref);
      if (!document || !document.canOverwrite) return { status: 'not-writable' };
      document.bytes = bytesOf(stage);
      phone.saved.push({ how: 'overwrite', name: document.name, bytes: document.bytes });
      return { status: 'saved', document: handOver(ref) };
    },
    saveAs: ({ stage, name }) => {
      const bytes = bytesOf(stage);
      const ref = keep({ name, bytes });
      phone.saved.push({ how: 'saveAs', name, bytes });
      return { status: 'saved', document: handOver(ref) };
    },
    share: ({ stage, name }) => {
      phone.shared.push({ name, bytes: bytesOf(stage) });
      return { status: 'shared' };
    },
    print: ({ stage }) => {
      phone.printed.push({ bytes: bytesOf(stage) });
      return { status: 'printed' };
    },
    keepDraft: ({ stage, id, meta }) => {
      const bytes = stage ? bytesOf(stage) : phone.drafts.get(id)?.bytes;
      if (!bytes) throw Object.assign(new Error('NO_CONTENT'), { code: 'NO_CONTENT' });
      phone.drafts.set(id, { meta, bytes, changedAt: Date.now() });
    },
    drafts: () => ({
      drafts: [...phone.drafts].map(([id, { meta, bytes, changedAt }]) => {
        const copy = String(++count);
        copies.set(copy, bytes);
        return { id, meta, url: `/__native/${copy}`, size: bytes.length, changedAt };
      }),
    }),
    dropDrafts: ({ ids }) => void ids.forEach((id) => phone.drafts.delete(id)),
    keep: ({ key, value }) => void (value === null ? phone.kept.delete(key) : phone.kept.set(key, value)),
    kept: ({ key }) => ({ value: phone.kept.get(key) ?? null }),
    toggleBackButtonHandler: ({ enabled }) => void (phone.canGoBack = enabled),
    openExternal: ({ url }) => void phone.opened.push(url),
  };

  await page.route('**/__native/*', async (route) => {
    // A large file takes its time to read, while a release is answered at once.
    if (phone.slowWhole && !route.request().headers().range) {
      await new Promise((resolve) => setTimeout(resolve, phone.slowWhole));
    }
    if (route.request().headers().range !== 'bytes=0-0') await phone.holdReads;
    const body = copies.get(route.request().url().split('/').pop());
    // A copy that is gone, or a phone that says it has lost it.
    if (!body || phone.gone || phone.reads.bytes >= phone.goneAfter)
      return route.fulfill({ status: 404, body: '' });
    const range = /bytes=(\d+)-(\d+)/.exec(route.request().headers().range ?? '');
    if (!range) {
      phone.reads.whole += 1;
      return route.fulfill({ body, contentType: 'application/octet-stream' });
    }
    const [from, to] = [Number(range[1]), Math.min(Number(range[2]) + 1, body.length)];
    phone.reads.parts += 1;
    phone.reads.bytes += to - from;
    return route.fulfill({
      status: 206,
      headers: { 'content-range': `bytes ${from}-${to - 1}/${body.length}` },
      // Android's own server goes on to the end of the file. Here a little more says the same and stays quick.
      body: body.subarray(from, to + 100_000),
      contentType: 'application/octet-stream',
    });
  });
  await page.exposeFunction('__phone', async (method, options) => {
    phone.calls.push(method);
    await phone.holds[method];
    const fault = phone.faults[method];
    if (fault === 'cancelled' || fault === 'not-writable') return { answer: { status: fault } };
    if (fault === 'UNCONFIRMED' && method === 'overwrite')
      phone.late = { ref: options.ref, bytes: bytesOf(options.stage) };
    if (fault) return { error: fault };
    try {
      const answer = methods[method](options ?? {});
      await phone.answers[method];
      return { answer };
    } catch (error) {
      if (!error.code) throw error;
      return { error: error.code };
    }
  });
  await page.addInitScript((names) => {
    const listeners = { documentsArrived: new Set(), documentComing: new Set() };
    window.__arrive = (arrived) => listeners.documentsArrived.forEach((l) => l(arrived));
    window.__coming = (name) => listeners.documentComing.forEach((l) => l({ name }));
    const plugin = {
      addListener: async (event, listener) => {
        listeners[event].add(listener);
        return { remove: async () => void listeners[event].delete(listener) };
      },
    };
    for (const name of names)
      plugin[name] = async (options) => {
        const { answer, error } = await window.__phone(name, options);
        if (error) throw Object.assign(new Error(error), { code: error });
        return answer;
      };
    const backListeners = [];
    window.__back = () => backListeners.forEach((l) => l());
    const app = {
      addListener: async (_event, listener) => {
        backListeners.push(listener);
        return { remove: async () => void backListeners.splice(backListeners.indexOf(listener), 1) };
      },
      toggleBackButtonHandler: plugin.toggleBackButtonHandler,
    };
    delete plugin.toggleBackButtonHandler;
    window.Capacitor = { Plugins: { NamatDocument: plugin, App: app } };
  }, Object.keys(methods));

  return phone;
}
