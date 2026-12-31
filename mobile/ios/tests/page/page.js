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
  log(`${how} name=${doc.name} size=${doc.size} read=${state.bytes.length} hash=${hash(state.bytes)} ` +
    `canOverwrite=${doc.canOverwrite} isLasting=${doc.isLasting} ms=${Math.round(performance.now() - started)}`);
  // With "hold" on, the page never says it has the document, as when it ends while reading.
  if (!localStorage.getItem('hold')) await native.release({ ref: doc.ref });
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

const actions = {
  pick: async () => {
    const { documents, failed } = await native.pick({ multiple: false });
    if (!documents.length && !failed.length) log('pick cancelled');
    await arrived('picked', { documents, failed });
  },
  'pick several': async () => {
    await arrived('picked', await native.pick({ multiple: true }));
  },
  'pick picture': async () => {
    const result = await native.pickImage();
    if (result.status !== 'chosen') return log('picture cancelled');
    const image = new Image();
    image.src = result.picture.url;
    await image.decode();
    const bytes = await read(result.picture.url);
    log(`picture name=${result.picture.name} size=${bytes.length} width=${image.naturalWidth}`);
    await native.release({ ref: result.picture.ref });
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
  await native.addListener('documentsArrived', (batch) => arrived('sent', batch));
  log(`loaded ${Math.random().toString(36).slice(2, 8)}`);
  await arrived('waiting', await native.takeWaiting());
  log('ready');
})().catch((error) => log(`start failed ${error.message}`));
