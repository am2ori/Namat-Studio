// Calls every function of src/platform/nativeDocument.ts and writes what came back, for the tests to read.
const native = window.Capacitor.Plugins.NamatDocument;
const state = { bytes: null, ref: localStorage.getItem('ref'), saves: 0 };

function log(text) {
  const line = document.createElement('p');
  line.textContent = text;
  document.getElementById('log').prepend(line);
  console.log(text);
}

/** FNV-1a, the same as the file owner app computes. */
function hash(bytes) {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

async function read(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`fetch ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function take(how, doc) {
  const started = performance.now();
  state.bytes = await read(doc.url);
  state.ref = doc.ref;
  localStorage.setItem('ref', doc.ref);
  const sha = window.crypto?.subtle
    ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', state.bytes))].map((b) => b.toString(16).padStart(2, '0')).join('')
    : null;
  log(`${how} name=${doc.name} size=${doc.size} read=${state.bytes.length} hash=${hash(state.bytes)} ` +
    `sha=${sha === null ? 'unchecked' : sha === doc.sha256 ? 'ok' : 'wrong'} ` +
    `canOverwrite=${doc.canOverwrite} isLasting=${doc.isLasting} ms=${Math.round(performance.now() - started)}`);
  // With "hold" on, the page never says it has the document, as when it ends while reading.
  if (!localStorage.getItem('hold')) {
    if (how === 'waiting' || how === 'sent' || how === 'picked') await native.received({ url: doc.url });
    await native.release({ url: doc.url });
  }
}

function base64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** The document with a line added: a PDF stays a PDF. */
function changed() {
  const added = new TextEncoder().encode(`%saved ${++state.saves}\n`);
  const next = new Uint8Array(state.bytes.length + added.length);
  next.set(state.bytes);
  next.set(added, state.bytes.length);
  return next;
}

async function withStage(bytes, use) {
  const { stage } = await native.beginStage({ size: bytes.length });
  try {
    for (let i = 0; i < bytes.length; i += 1 << 19) {
      await native.appendStage({ stage, base64: base64(bytes.subarray(i, i + (1 << 19))) });
    }
    return await use(stage);
  } finally {
    await native.dropStage({ stage });
  }
}

async function arrived(how, { documents, failed }) {
  for (const doc of documents) await take(how, doc);
  for (const name of failed) log(`${how} failed=${name}`);
}

// A trial of the web view's own database: does it keep large values over the end of the app, byte for byte?
const trialDatabase = () =>
  new Promise((done, failed) => {
    const request = indexedDB.open('namat-trial', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('values');
    request.onsuccess = () => done(request.result);
    request.onerror = () => failed(request.error);
  });

async function inStore(mode, use) {
  const database = await trialDatabase();
  return new Promise((done, failed) => {
    const transaction = database.transaction('values', mode);
    const request = use(transaction.objectStore('values'));
    transaction.oncomplete = () => done(request.result);
    transaction.onerror = transaction.onabort = () => failed(transaction.error);
  });
}

/** The i-th megabyte: every four bytes differ, so that a piece in the wrong place is seen. */
function megabyte(i) {
  const words = new Uint32Array(1 << 18);
  for (let k = 0; k < words.length; k++) words[k] = i * words.length + k;
  return new Uint8Array(words.buffer);
}

async function writeTrial(kind, megabytes) {
  let value;
  if (kind === 'blob') {
    value = new Blob(Array.from({ length: megabytes }, (_, i) => megabyte(i)));
  } else {
    value = new Uint8Array(megabytes << 20);
    for (let i = 0; i < megabytes; i++) value.set(megabyte(i), i << 20);
  }
  const started = performance.now();
  await inStore('readwrite', (store) => store.put(value, 'value'));
  log(`idb written kind=${kind} megabytes=${megabytes} ms=${Math.round(performance.now() - started)}`);
}

// What to read is in the button's name: what the page wrote to its local storage just before the app ended may be lost.
async function readTrial(kind, megabytes) {
  const started = performance.now();
  const value = await inStore('readonly', (store) => store.get('value'));
  if (!value) return log(`idb read kind=${kind} megabytes=${megabytes} equal=false missing`);
  const size = value instanceof Blob ? value.size : value.length;
  let equal = size === Number(megabytes) << 20;
  for (let i = 0; equal && i < Number(megabytes); i++) {
    const part = value instanceof Blob
      ? new Uint8Array(await value.slice(i << 20, (i + 1) << 20).arrayBuffer())
      : value.subarray(i << 20, (i + 1) << 20);
    equal = megabyte(i).every((byte, k) => byte === part[k]);
  }
  log(`idb read kind=${kind} megabytes=${megabytes} equal=${equal} ms=${Math.round(performance.now() - started)}`);
}

const actions = {
  'idb blob 50': () => writeTrial('blob', 50),
  'idb blob 300': () => writeTrial('blob', 300),
  'idb bytes 50': () => writeTrial('bytes', 50),
  'idb bytes 300': () => writeTrial('bytes', 300),
  'idb read blob 50': () => readTrial('blob', 50),
  'idb read blob 300': () => readTrial('blob', 300),
  'idb read bytes 50': () => readTrial('bytes', 50),
  'idb read bytes 300': () => readTrial('bytes', 300),
  pick: async () => {
    const { documents, failed } = await native.pick({ multiple: false });
    if (!documents.length && !failed.length) log('pick cancelled');
    await arrived('picked', { documents, failed });
  },
  // Large files will be read in parts: the parts first, and the whole file only when asked, so that the memory of each
  // can be told apart.
  'pick parts': async () => {
    const { documents } = await native.pick({ multiple: false });
    const doc = documents[0];
    // Had, so that the next page is not sent it again. The copy stays until it is released.
    await native.received({ url: doc.url });
    localStorage.setItem('copy', doc.url);
    state.parts = { doc, pieces: [] };
    const piece = 64 * 1024;
    for (const [where, from] of [['start', 0], ['middle', Math.floor(doc.size / 2)], ['end', doc.size - piece]]) {
      const started = performance.now();
      const response = await fetch(doc.url, { headers: { Range: `bytes=${from}-${from + piece - 1}` } });
      const bytes = new Uint8Array(await response.arrayBuffer());
      state.parts.pieces.push({ from, bytes });
      log(`part at=${where} status=${response.status} bytes=${bytes.length} ms=${Math.round(performance.now() - started)}`);
    }
    log(`parts read size=${doc.size}`);
  },
  'old copy': async () => {
    const response = await fetch(localStorage.getItem('copy')).catch(() => null);
    log(`old copy ${response?.ok ? 'there' : 'gone'}`);
  },
  whole: async () => {
    const { doc, pieces } = state.parts;
    const blob = await (await fetch(doc.url)).blob();
    let equal = blob.size === doc.size;
    for (const { from, bytes } of pieces) {
      const same = new Uint8Array(await blob.slice(from, from + bytes.length).arrayBuffer());
      equal = equal && same.length === bytes.length && same.every((byte, i) => byte === bytes[i]);
    }
    log(`whole size=${blob.size} equal=${equal}`);
    state.parts.blob = blob;
  },
  // 1000 pieces of 64 KB at random places, 8 at a time, against the whole file; then requests stopped half way.
  pieces: async () => {
    const { doc, blob } = state.parts;
    const piece = 64 * 1024;
    const ask = (from, signal) => fetch(doc.url, { headers: { Range: `bytes=${from}-${from + piece - 1}` }, signal });
    const places = Array.from({ length: 1000 }, () => Math.floor(Math.random() * (doc.size - piece)));
    let wrong = 0;
    const started = performance.now();
    let next = 0;
    let busy = 0;
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (next < places.length) {
        const from = places[next++];
        const asked = performance.now();
        const bytes = new Uint8Array(await (await ask(from)).arrayBuffer());
        busy += performance.now() - asked;
        const same = new Uint8Array(await blob.slice(from, from + piece).arrayBuffer());
        if (bytes.length !== piece || !bytes.every((byte, i) => byte === same[i])) wrong++;
      }
    }));
    log(`pieces count=${places.length} wrong=${wrong} ms=${Math.round(performance.now() - started)} each=${Math.round(busy / places.length)}`);
    const stopped = await Promise.all(places.slice(0, 100).map(async (from, i) => {
      const control = new AbortController();
      if (i % 2) setTimeout(() => control.abort(), i % 7);
      else control.abort();
      try {
        await (await ask(from, control.signal)).arrayBuffer();
        return 0;
      } catch (error) {
        return error.name === 'AbortError' ? 1 : 1000;
      }
    }));
    const after = (await (await ask(0)).arrayBuffer()).byteLength;
    log(`stopped aborted=${stopped.reduce((a, b) => a + b, 0)} after=${after}`);
    await native.release({ url: doc.url });
  },
  'pick picture': async () => {
    const result = await native.pickImage();
    if (result.status !== 'chosen') return log('picture cancelled');
    const image = new Image();
    image.src = result.picture.url;
    await image.decode();
    const bytes = await read(result.picture.url);
    log(`picture name=${result.picture.name} size=${bytes.length} width=${image.naturalWidth}`);
    await native.release({ url: result.picture.url });
  },
  reopen: async () => {
    const result = await native.reopen({ ref: state.ref });
    if (result.status === 'missing') log('reopen missing');
    else await take('reopened', result.document);
  },
  'save into': async () => {
    const bytes = changed();
    log(`saving hash=${hash(bytes)}`);
    const result = await withStage(bytes, (stage) => native.overwrite({ stage, ref: state.ref }));
    log(`overwrite ${result.status}`);
    if (result.status === 'saved') await take('after-overwrite', result.document);
  },
  'save as': async () => {
    const result = await withStage(changed(), (stage) =>
      native.saveAs({ stage, name: 'saved copy.pdf', mimeType: 'application/pdf' }));
    log(`saveAs ${result.status}`);
    if (result.status === 'saved') await take('after-save-as', result.document);
  },
  share: async () => {
    const result = await withStage(state.bytes, (stage) =>
      native.share({ stage, name: 'shared.pdf', mimeType: 'application/pdf' }));
    log(`share ${result.status}`);
  },
  print: async () => {
    const result = await withStage(state.bytes, (stage) => native.print({ stage, jobName: 'fixture' }));
    log(`print ${result.status}`);
  },
  'keep draft': async () => {
    await withStage(changed(), (stage) => native.keepDraft({ stage, id: 'one', meta: '{"page":1}' }));
    log('draft kept');
  },
  drafts: async () => {
    const { drafts } = await native.drafts();
    for (const draft of drafts) {
      const bytes = await read(draft.url);
      log(`draft id=${draft.id} meta=${draft.meta} size=${draft.size} hash=${hash(bytes)}`);
    }
    log(`drafts ${drafts.length}`);
  },
  hold: async () => {
    localStorage.setItem('hold', 'yes');
    log('holding');
  },
  unhold: async () => {
    localStorage.removeItem('hold');
    log('not holding');
  },
  keep: async () => {
    const before = await native.kept({ key: 'signatures' });
    log(`kept before=${before.value}`);
    await native.keep({ key: 'signatures', value: `signed${++state.saves}` });
    log(`kept after=${(await native.kept({ key: 'signatures' })).value}`);
  },
  unkeep: async () => {
    await native.keep({ key: 'signatures', value: null });
    log(`kept removed=${(await native.kept({ key: 'signatures' })).value}`);
  },
  forget: async () => {
    await native.forget({ refs: null });
    log('forgotten');
  },
  memory: async () => {
    log(`memory bytes=${(await native.deviceMemory()).bytes}`);
  },
  window: async () => {
    log(`window ${window.innerWidth}x${window.innerHeight} dark=${matchMedia('(prefers-color-scheme: dark)').matches}`);
  },
};

for (const [name, action] of Object.entries(actions)) {
  const button = document.createElement('button');
  button.textContent = name;
  button.onclick = () => action().catch((error) => log(`${name} rejected code=${error.code} ${error.message}`));
  document.getElementById('buttons').append(button);
}

for (const type of ['pointerdown', 'pointerup']) {
  addEventListener(type, (event) => {
    if (event.target.id === 'log' || event.target.parentElement?.id === 'log') {
      log(`${type} pointerType=${event.pointerType} pressure=${event.pressure} width=${event.width}`);
    }
  });
}

(async () => {
  await native.addListener('documentComing', ({ name }) => log(`coming ${name}`));
  await native.addListener('documentsArrived', (batch) =>
    arrived('sent', batch).catch((error) => log(`sent rejected code=${error.code} ${error.message}`)));
  log(`loaded ${Math.random().toString(36).slice(2, 8)}`);
  await arrived('waiting', await native.takeWaiting());
  log('ready');
})().catch((error) => log(`start failed ${error.message}`));
