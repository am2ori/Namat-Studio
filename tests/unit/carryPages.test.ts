import { readFileSync } from 'node:fs';
import * as lib from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { carryPages } from '../../src/services/carryPages';
import { extractPagesBytes, mergePdfFilesBytes } from '../../src/services/pdfWriter';
import * as parts from '../shared/pdfParts';

const theirs = (which: 'a' | 'b') => readFileSync(`tests/shared/theirs-${which}.pdf`);

async function merged(first: Uint8Array, second: Uint8Array) {
  const dest = await parts.load(first);
  const src = await parts.load(second);
  const result = carryPages(lib, dest, src, src.getPageIndices(), { attachments: true });
  const bytes = await dest.save();
  return { bytes, result, doc: await parts.load(bytes) };
}

async function extracted(from: Uint8Array, pages: number[]) {
  const dest = await lib.PDFDocument.create();
  carryPages(
    lib,
    dest,
    await parts.load(from),
    pages.map((n) => n - 1),
    { attachments: false }
  );
  return parts.load(await dest.save());
}

describe('a file added to another', () => {
  it('brings layers, links, bookmarks, labels, attachments and its form along', async () => {
    const [a, b] = [theirs('a'), theirs('b')];
    const { doc, bytes } = await merged(a, b);
    expect(doc.getPageCount()).toBe(6);
    expect(parts.layers(doc)).toEqual([
      ['A layer', true],
      ['B layer', true],
    ]);
    const own = await parts.load(a);
    const other = await parts.load(b);
    // Each bookmark and link leads where it led, three pages further on.
    expect(parts.bookmarks(doc).slice(3)).toEqual(
      parts.bookmarks(other).map(([title, page]) => [title, (page as number) + 3])
    );
    expect(parts.bookmarks(doc).slice(0, 3)).toEqual(parts.bookmarks(own));
    for (const page of [1, 2, 3]) {
      const before = parts.links(other, page);
      expect(parts.links(doc, page + 3)).toHaveLength(before.length);
      for (const [i, target] of parts.links(doc, page + 3).entries()) {
        // By name before or not: now written out, and on a page of the added file.
        if (typeof before[i] === 'number') expect(target).toBe((before[i] as number) + 3);
        else if (before[i] !== undefined) expect(target).toBeGreaterThan(3);
      }
    }
    expect(parts.attachments(doc)).toEqual(['A.txt', 'B.txt']);
    expect(parts.labels(doc)).toEqual(['0:/r', '2:A-/D@5', '3:/r@1', '5:A-/D@5']);
    expect(parts.form(doc).fields).toEqual(['qtyA', 'totalA', 'qtyB', 'totalB']);
    expect(parts.form(doc).order).toEqual(['totalA', 'totalB']);
    expect(bytes.length).toBeLessThan(a.length + b.length);
  });

  it('gives a field whose name is taken a new one, in the sums too', async () => {
    const a = theirs('a');
    const { doc, result } = await merged(a, a);
    expect(parts.form(doc).fields).toEqual(['qtyA', 'totalA', 'qtyA_2', 'totalA_2']);
    expect(Object.fromEntries(result.renamed)).toEqual({ qtyA: 'qtyA_2', totalA: 'totalA_2' });
    expect(parts.form(doc).scripts).toContain('getField("qtyA_2")');
    expect(parts.form(doc).scripts).toContain('getField("qtyA")');
    expect(parts.attachments(doc)).toEqual(['A (2).txt', 'A.txt']);
    expect(parts.layers(doc)).toHaveLength(2);
  });
});

describe('extracted pages', () => {
  it('keep their layers, links, bookmarks, labels and fields', async () => {
    const doc = await extracted(theirs('a'), [1, 2, 3]);
    const own = await parts.load(theirs('a'));
    expect(parts.layers(doc)).toEqual([['A layer', true]]);
    expect(parts.bookmarks(doc)).toEqual(parts.bookmarks(own));
    expect(parts.links(doc, 1).every((target) => typeof target !== 'string')).toBe(true);
    expect(parts.labels(doc)).toEqual(['0:/r@1', '2:A-/D@5']);
    expect(parts.form(doc).fields).toEqual(['qtyA', 'totalA']);
    expect(parts.form(doc).order).toEqual(['totalA']);
  });

  it('carry nothing of the pages that stay behind', async () => {
    const doc = await extracted(theirs('a'), [3]);
    const all = parts.everything(doc);
    expect(all).toContain('A page 3');
    // The form and its sum are on page 2, the hidden line and its layer on page 1.
    const left = [
      'A page 1',
      'HIDDEN A',
      'A layer',
      'A page 2',
      'A chapter 1',
      'A chapter 2',
      'qtyA',
      'totalA',
    ];
    for (const words of left) expect(all).not.toContain(words);
    expect(parts.bookmarks(doc)).toEqual([['A chapter 3', 1]]);
    expect(parts.attachments(doc)).toEqual([]);
    expect(parts.labels(doc)).toEqual(['0:A-/D@5']);
  });

  it('take the order that was asked for, and a page twice', async () => {
    const doc = await extracted(theirs('a'), [3, 1, 3]);
    expect(doc.getPageCount()).toBe(3);
    expect(parts.bookmarks(doc)).toEqual([
      ['A chapter 1', 2],
      ['A chapter 3', 1],
    ]);
  });
});

const N = (name: string) => lib.PDFName.of(name);
/** A PNG of one black dot. */
const DOT =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XMWZvwAAAABJRU5ErkJggg==';
const pictures = (doc: lib.PDFDocument) => parts.everything(doc).match(/\/Subtype \/Image/g)?.length ?? 0;

it('a picture listed for all pages comes only with the page that shows it', async () => {
  const doc = await lib.PDFDocument.create();
  const { context } = doc;
  const shared = context.obj({}) as lib.PDFDict;
  const listed = context.obj({}) as lib.PDFDict;
  shared.set(N('XObject'), context.register(listed));
  const sharedRef = context.register(shared);
  for (let i = 0; i < 3; i++) {
    const page = doc.addPage([200, 200]);
    const picture = await doc.embedPng(Buffer.from(DOT, 'base64'));
    await picture.embed();
    listed.set(N(`Im${i}`), picture.ref);
    page.node.set(N('Contents'), context.register(context.flateStream(`q 9 0 0 9 9 9 cm /Im${i} Do Q`)));
    page.node.delete(N('Resources'));
  }
  doc.catalog.Pages().set(N('Resources'), sharedRef);
  const made = await doc.save();
  expect(pictures(await parts.load(made))).toBeGreaterThanOrEqual(3);
  const one = pictures(await extracted(made, [2]));
  const two = pictures(await extracted(made, [1, 3]));
  // A picture with see-through parts is two objects: its own and its mask.
  expect(two).toBe(2 * one);
  expect(one * 3).toBe(pictures(await parts.load(made)));
});

it('a sum that names its fields in one text follows their new names', async () => {
  const doc = await parts.load(theirs('a'));
  const field = doc.getForm().getTextField('totalA').acroField.dict;
  const script = 'AFSimple_Calculate("SUM", "qtyA, totalA");';
  field.set(
    N('AA'),
    doc.context.obj({ C: { S: 'JavaScript', JS: lib.PDFString.of(script.replace(/[()]/g, '\\$&')) } })
  );
  const bytes = await doc.save({ updateFieldAppearances: false });
  const { doc: out } = await merged(bytes, bytes);
  expect(parts.form(out).scripts).toContain('AFSimple_Calculate("SUM", "qtyA_2, totalA_2")');
});

describe('a file with odd things in it', () => {
  const places: [string, (doc: lib.PDFDocument, odd: lib.PDFObject) => void][] = [
    ['Names', (d, odd) => d.catalog.set(N('Names'), odd)],
    ['Names/Dests', (d, odd) => d.catalog.set(N('Names'), d.context.obj({ Dests: odd }))],
    ['Names/EmbeddedFiles', (d, odd) => d.catalog.set(N('Names'), d.context.obj({ EmbeddedFiles: odd }))],
    [
      'a name list',
      (d, odd) => d.catalog.set(N('Names'), d.context.obj({ Dests: { Names: odd, Kids: [odd] } })),
    ],
    ['Dests', (d, odd) => d.catalog.set(N('Dests'), odd)],
    ['AcroForm', (d, odd) => d.catalog.set(N('AcroForm'), odd)],
    [
      'Fields',
      (d, odd) => d.catalog.set(N('AcroForm'), d.context.obj({ Fields: odd, CO: odd, SigFlags: N('x') })),
    ],
    ['a field', (d, odd) => d.catalog.set(N('AcroForm'), d.context.obj({ Fields: [odd] }))],
    ['DR', (d, odd) => d.catalog.lookup(N('AcroForm'), lib.PDFDict).set(N('DR'), odd)],
    [
      'DR/Font',
      (d, odd) => d.catalog.lookup(N('AcroForm'), lib.PDFDict).set(N('DR'), d.context.obj({ Font: odd })),
    ],
    ['OCProperties', (d, odd) => d.catalog.set(N('OCProperties'), odd)],
    ['OCProperties/D', (d, odd) => d.catalog.set(N('OCProperties'), d.context.obj({ OCGs: odd, D: odd }))],
    ['Outlines', (d, odd) => d.catalog.set(N('Outlines'), odd)],
    [
      'a bookmark',
      (d, odd) => d.catalog.set(N('Outlines'), d.context.obj({ First: odd, Last: odd, Count: N('x') })),
    ],
    ['PageLabels', (d, odd) => d.catalog.set(N('PageLabels'), odd)],
    ['Nums', (d, odd) => d.catalog.set(N('PageLabels'), d.context.obj({ Nums: [odd, odd], Kids: [odd] }))],
    ['Annots', (d, odd) => d.getPage(0).node.set(N('Annots'), odd)],
    ['an annotation', (d, odd) => d.getPage(0).node.set(N('Annots'), d.context.obj([odd]))],
    ['Resources', (d, odd) => d.getPage(0).node.set(N('Resources'), odd)],
    ['Contents', (d, odd) => d.getPage(0).node.set(N('Contents'), d.context.obj([odd]))],
  ];
  const odds: [string, (doc: lib.PDFDocument) => lib.PDFObject][] = [
    ['a number', () => lib.PDFNumber.of(7)],
    ['a stream', (d) => d.context.register(d.context.stream('x'))],
    ['a reference to nothing', (d) => d.context.nextRef()],
  ];

  async function spoilt(place: (typeof places)[number], odd: (typeof odds)[number]) {
    const doc = await parts.load(theirs('a'));
    place[1](doc, odd[1](doc));
    return doc.save({ updateFieldAppearances: false, useObjectStreams: false });
  }

  for (const place of places) {
    it(`is still merged and extracted: ${place[0]}`, async () => {
      for (const odd of odds) {
        const bad = await spoilt(place, odd);
        const good = theirs('b');
        for (const [first, second] of [
          [bad, good],
          [good, bad],
        ])
          expect((await merged(first, second)).doc.getPageCount(), odd[0]).toBe(6);
        expect((await extracted(bad, [1, 3])).getPageCount(), odd[0]).toBe(2);
      }
    });
  }
});

it('a signed file that is added keeps what the signature shows, not the signature', async () => {
  const doc = await lib.PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const { context } = doc;
  const look = context.register(
    context.stream('0 0 1 rg 0 0 100 40 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 40] })
  );
  const value = context.register(context.obj({ Type: 'Sig', Contents: lib.PDFHexString.of('00') }));
  const widget = context.register(
    context.obj({
      Type: 'Annot',
      Subtype: 'Widget',
      FT: 'Sig',
      T: lib.PDFString.of('signed'),
      V: value,
      Rect: [50, 50, 150, 90],
      AP: { N: look },
    })
  );
  page.node.set(N('Annots'), context.obj([widget]));
  doc.catalog.set(N('AcroForm'), context.obj({ Fields: [widget], SigFlags: 3 }));
  const signed = await doc.save({ updateFieldAppearances: false });

  const { bytes } = await mergePdfFilesBytes(theirs('a'), [signed]);
  const out = await parts.load(bytes);
  expect(parts.form(out).fields).toEqual(['qtyA', 'totalA']);
  expect(parts.everything(out)).not.toContain('/Sig');
  expect(parts.everything(out)).toContain('0 0 1 rg');
});

it('extracted pages keep the language and the reading direction of their document', async () => {
  const doc = await parts.load(theirs('a'));
  doc.catalog.set(N('Lang'), lib.PDFString.of('ar'));
  doc.catalog.set(N('ViewerPreferences'), doc.context.obj({ Direction: 'R2L', HideToolbar: true }));
  const out = await parts.load(await extractPagesBytes(await doc.save(), [2]));
  expect((out.catalog.lookup(N('Lang')) as lib.PDFString).decodeText()).toBe('ar');
  expect(out.catalog.lookup(N('ViewerPreferences'))?.toString()).toBe('<<\n/Direction /R2L\n>>');

  const other = await lib.PDFDocument.create();
  other.addPage();
  const plain = await parts.load(await extractPagesBytes(await other.save(), [1]));
  expect(plain.catalog.has(N('Lang'))).toBe(false);
  expect(plain.catalog.has(N('ViewerPreferences'))).toBe(false);
});

/** Two pages, each drawn by a form; both forms point at one list with both pictures. */
async function twoForms(names: [string, string], holder: 'form' | 'mask' | 'pattern' = 'form') {
  const doc = await lib.PDFDocument.create();
  const { context } = doc;
  const pictures = context.obj({}) as lib.PDFDict;
  const shared = context.register(context.obj({ XObject: context.register(pictures) }));
  for (let i = 0; i < 2; i++) {
    const page = doc.addPage([200, 200]);
    const picture = await doc.embedPng(Buffer.from(DOT, 'base64'));
    await picture.embed();
    pictures.set(N(names[i]), picture.ref);
    const draws = `q 90 0 0 90 9 9 cm /${names[i]} Do Q`;
    const frame = { BBox: [0, 0, 200, 200], Resources: shared };
    const own = context.obj({}) as lib.PDFDict;
    let content: string;
    if (holder === 'pattern') {
      const tile = { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, XStep: 200, YStep: 200 };
      own.set(
        N('Pattern'),
        context.obj({ P: context.register(context.flateStream(draws, { ...tile, ...frame })) })
      );
      content = '/Pattern cs /P scn 0 0 200 200 re f';
    } else {
      const group = { Type: 'XObject', Subtype: 'Form', Group: { S: 'Transparency', CS: 'DeviceGray' } };
      const form = context.register(context.flateStream(draws, { ...group, ...frame }));
      if (holder === 'mask') {
        own.set(N('ExtGState'), context.obj({ G: { SMask: { S: 'Alpha', G: form } } }));
        content = '/G gs 1 0 0 rg 0 0 200 200 re f';
      } else {
        // The same name as a picture of the shared list: it must not bring that picture along.
        own.set(N('XObject'), context.obj({ Im0: form }));
        content = '/Im0 Do';
      }
    }
    page.node.set(N('Resources'), context.register(own));
    page.node.set(N('Contents'), context.register(context.flateStream(content)));
  }
  return doc.save();
}

for (const holder of ['form', 'mask', 'pattern'] as const) {
  it(`a ${holder} with a shared list of its own brings only what it draws`, async () => {
    for (const names of [
      ['Im0', 'Im1'],
      ['Im1', 'Im0'],
    ] as [string, string][]) {
      const made = await twoForms(names, holder);
      const one = pictures(await extracted(made, [1]));
      expect(one).toBeGreaterThan(0);
      expect(pictures(await extracted(made, [2]))).toBe(one);
      expect(pictures(await parts.load(made))).toBe(2 * one);
    }
  });
}

it('a soft mask that takes a picture from the list of the page keeps it', async () => {
  const doc = await parts.load(await twoForms(['Im0', 'Im1'], 'mask'));
  const mask = doc.getPage(0).node.Resources()!.lookup(N('ExtGState'), lib.PDFDict);
  const form = mask.lookup(N('G'), lib.PDFDict).lookup(N('SMask'), lib.PDFDict).lookup(N('G'), lib.PDFStream);
  // The mask's form has no list: the picture stands in the page's.
  const listed = form.dict.lookup(N('Resources'), lib.PDFDict).lookup(N('XObject'), lib.PDFDict);
  form.dict.delete(N('Resources'));
  doc
    .getPage(0)
    .node.Resources()!
    .set(N('XObject'), doc.context.obj({ Im0: listed.get(N('Im0'))! }));
  const out = await extracted(await doc.save(), [1]);
  expect(pictures(out)).toBe(pictures(await extracted(await twoForms(['Im0', 'Im1']), [1])));
});
