/** A form with every kind of field, filling it on either interface, and reading it as another program does. */
import { PDFDocument, PDFHexString, PDFName, PDFString, degrees, rgb } from 'pdf-lib';
import { expect, type Page } from '@playwright/test';

export async function fullForm(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const form = doc.getForm();
  const framed = { borderColor: rgb(0, 0, 0.6), backgroundColor: rgb(0.9, 0.95, 1), borderWidth: 1 };
  const at = (y: number, width = 220, height = 24, x = 60) => ({ x, y, width, height, ...framed });

  form.createTextField('name').addToPage(page, at(760));
  const several = form.createTextField('notes');
  several.enableMultiline();
  several.addToPage(page, at(660, 300, 80));
  const comb = form.createTextField('code');
  comb.setMaxLength(6);
  comb.addToPage(page, at(620, 180));
  comb.enableCombing();
  form.createTextField('person.city').addToPage(page, at(580));
  const twice = form.createTextField('twice');
  twice.addToPage(page, at(540, 150));
  twice.addToPage(page, at(540, 150, 24, 300));
  const old = form.createTextField('old');
  old.setText('was here');
  old.addToPage(page, at(500));
  form.createCheckBox('agree').addToPage(page, at(460, 20, 20));
  const group = form.createRadioGroup('size');
  group.addOptionToPage('small', page, at(420, 20, 20));
  group.addOptionToPage('large', page, at(420, 20, 20, 100));
  const dropdown = form.createDropdown('team');
  dropdown.addOptions(['Seeds', 'الحديقة', 'Water']);
  dropdown.addToPage(page, at(370));
  const list = form.createOptionList('day');
  list.addOptions(['Sunday', 'الاثنين']);
  list.addToPage(page, at(300, 150, 50));

  const turned = doc.addPage([595, 842]);
  turned.setRotation(degrees(90));
  form.createTextField('turned').addToPage(turned, { ...at(250, 220, 30, 300), rotate: degrees(90) });
  return Buffer.from(await doc.save());
}

export const ANSWERS = {
  ar: {
    name: 'سارة أحمد',
    notes: 'السطر الأول\nالسطر الثاني لا يُقطع',
    code: 'أ١٢',
    city: 'عمّان',
    twice: 'مرتان',
    team: 'الحديقة',
    turned: 'على صفحة مقلوبة',
  },
  en: {
    name: 'Sara Ahmad',
    notes: 'first line\nsecond line',
    code: 'AB12',
    city: 'Amman',
    twice: 'both boxes',
    team: 'Water',
    turned: 'turned page',
  },
};

const field = (page: Page, name: string) =>
  page.locator(`[title$=": ${name}"]`).first().locator('input, textarea, select, button').first();

/** Fills every field on the page, whichever interface shows it. */
export async function fill(page: Page, lang: 'ar' | 'en') {
  const a = ANSWERS[lang];
  await field(page, 'name').fill(a.name);
  await field(page, 'notes').fill(a.notes);
  await field(page, 'code').fill(a.code);
  await field(page, 'person.city').fill(a.city);
  await field(page, 'twice').fill(a.twice);
  await field(page, 'old').fill('');
  await field(page, 'agree').click();
  await page.locator('[title$=": size"] button').first().click(); // the right-hand one: 'large'
  await field(page, 'team').selectOption(a.team);
  await field(page, 'day').selectOption('الاثنين');
  const turned = field(page, 'turned');
  await turned.scrollIntoViewIfNeeded();
  await turned.fill(a.turned);
}

const open = (bytes: Uint8Array, password?: string) => PDFDocument.load(bytes, { password });

/** What the fields of a file hold, read without this app. */
export async function valuesOf(bytes: Uint8Array, password?: string) {
  const form = (await open(bytes, password)).getForm();
  const text = (name: string) => form.getTextField(name).getText() ?? '';
  return {
    name: text('name'),
    notes: text('notes').replace(/\r\n?/g, '\n'),
    code: text('code'),
    city: text('person.city'),
    twice: text('twice'),
    old: text('old'),
    agree: form.getCheckBox('agree').isChecked(),
    size: form.getRadioGroup('size').getSelected(),
    team: form.getDropdown('team').getSelected()[0],
    day: form.getOptionList('day').getSelected()[0],
    turned: text('turned'),
  };
}

export const filled = (lang: 'ar' | 'en') => {
  const { code, ...a } = ANSWERS[lang];
  return { ...a, code, old: '', agree: true, size: 'large', day: 'الاثنين' };
};

/** Another program changes two answers, as it would: the values, and its own look for them. */
export async function changedElsewhere(bytes: Uint8Array): Promise<Buffer> {
  const doc = await open(bytes);
  const form = doc.getForm();
  form.getTextField('name').setText('Omar Changed');
  form.getCheckBox('agree').uncheck();
  return Buffer.from(await doc.save());
}

/** Where the boxes of the first page are, from the empty form: by name, in page points from the top left. */
export async function boxesOf(bytes: Uint8Array) {
  const doc = await open(bytes);
  const height = doc.getPage(0).getHeight();
  const annots = doc.getPage(0).node.Annots()!.asArray();
  return doc
    .getForm()
    .getFields()
    .flatMap((f) =>
      f.acroField
        .getWidgets()
        .filter((w) => annots.some((ref) => doc.context.lookup(ref) === w.dict))
        .map((w) => {
          const r = w.getRectangle();
          return { name: f.getName(), x: r.x, y: height - r.y - r.height, width: r.width, height: r.height };
        })
    );
}

type Box = Awaited<ReturnType<typeof boxesOf>>[number];

/**
 * The first page as another program shows it, form appearances drawn (pdf.js, served to the page from node_modules):
 * for each box the dark pixels inside its frame, whether the frame is there, and the colour of its background.
 */
export async function looksOf(page: Page, bytes: Uint8Array, boxes: Box[]) {
  await page.route('**/__pdfjs/*', (route) =>
    route.fulfill({
      path: `node_modules/pdfjs-dist/build/${route.request().url().split('/').pop()}`,
      contentType: 'text/javascript',
    })
  );
  return page.evaluate(
    async ({ data, boxes }) => {
      const url = '/__pdfjs/pdf.min.mjs';
      const pdfjs = await import(/* @vite-ignore */ url);
      pdfjs.GlobalWorkerOptions.workerSrc = '/__pdfjs/pdf.worker.min.mjs';
      const task = pdfjs.getDocument({ data: new Uint8Array(data) });
      const first = await (await task.promise).getPage(1);
      const viewport = first.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [viewport.width, viewport.height];
      const context = canvas.getContext('2d')!;
      await first.render({ canvasContext: context, viewport, annotationMode: pdfjs.AnnotationMode.ENABLE })
        .promise;
      const pixels = (x: number, y: number, w: number, h: number) =>
        context.getImageData(x * 2, y * 2, Math.max(1, w * 2), Math.max(1, h * 2)).data;
      const dark = (d: Uint8ClampedArray) => {
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] < 120 && d[i + 1] < 120 && d[i + 2] < 100) n++;
        return n;
      };
      const out = boxes.map((b) => {
        const corner = pixels(b.x + 2, b.y + 2, 1, 1);
        const edge = pixels(b.x + b.width / 2, b.y, 1, 1);
        return {
          name: b.name,
          ink: dark(pixels(b.x + 2, b.y + 2, b.width - 4, b.height - 4)),
          background: [corner[0], corner[1], corner[2]],
          framed: edge[0] < 200,
        };
      });
      await task.destroy();
      return out;
    },
    { data: Array.from(bytes), boxes }
  );
}

/** What every box with an answer must show, and the emptied one must not. */
export function expectLooks(looks: Awaited<ReturnType<typeof looksOf>>, filledByScreen = true) {
  // The radio buttons are round, with nothing at the corners of their boxes.
  for (const box of looks.filter((b) => b.name !== 'size')) {
    expect(box.framed, `${box.name}: frame`).toBe(true);
    expect(box.background[2], `${box.name}: background`).toBeGreaterThan(240);
    expect(box.background[0], `${box.name}: background`).toBeLessThan(245);
  }
  if (!filledByScreen) return;
  const ink = (name: string) => looks.filter((b) => b.name === name).map((b) => b.ink);
  for (const name of ['name', 'notes', 'code', 'person.city', 'agree', 'team'])
    expect(ink(name)[0], name).toBeGreaterThan(15);
  // Both boxes of the field with two of them.
  for (const dots of ink('twice')) expect(dots).toBeGreaterThan(15);
  expect(ink('old')[0]).toBe(0);
}

/** The smallest form of a signature field with a value: enough for the file to count as signed. */
export async function signedFile() {
  const doc = await PDFDocument.create();
  const sheet = doc.addPage();
  const { context } = doc;
  const signature = context.register(
    context.obj({
      Type: 'Annot',
      Subtype: 'Widget',
      FT: 'Sig',
      T: PDFString.of('signature'),
      Rect: [10, 10, 110, 60],
      V: { Type: 'Sig', Filter: 'Adobe.PPKLite', ByteRange: [0, 0, 0, 0], Contents: PDFHexString.of('00') },
    })
  );
  sheet.node.set(PDFName.of('Annots'), context.obj([signature]));
  doc.catalog.set(PDFName.of('AcroForm'), context.obj({ SigFlags: 3, Fields: [signature] }));
  return Buffer.from(await doc.save());
}
