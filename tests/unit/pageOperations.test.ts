import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as pdfjsLib from 'pdfjs-dist';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFString,
  StandardFonts,
  decodePDFRawStream,
} from 'pdf-lib';
import { extractAllFormFields, loadPdfJsDocument } from '../../src/services/pdfEngine';
import {
  deletePageBytes,
  duplicatePageBytes,
  extractPagesBytes,
  insertBlankPageBytes,
  mergePdfFilesBytes,
  movePageBytes,
  protectPdfBytes,
  rotatePageBytes,
  verifyPdfOutput,
} from '../../src/services/pdfWriter';
import { mergeRestoredFormFields } from '../../src/services/editablePdf';

// The app's own address for it is one of its web server.
pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(
  resolve('node_modules/pdfjs-dist/build/pdf.worker.min.mjs')
).href;

/** Three pages; a form with a text field, a choice of two and a link from page 1 to page 3 when `form` is set. */
async function makeDoc({ form = false } = {}): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++) {
    doc.addPage([400, 300 + i]).drawText(`Page number ${i}`, { x: 50, y: 150, size: 24, font });
  }
  if (form) {
    const [first, second, third] = doc.getPages();
    const fields = doc.getForm();
    fields.createTextField('name').addToPage(first, { x: 20, y: 20, width: 100, height: 20 });
    fields.createTextField('city').addToPage(second, { x: 20, y: 20, width: 100, height: 20 });
    const choice = fields.createRadioGroup('choice');
    choice.addOptionToPage('yes', third, { x: 20, y: 20, width: 20, height: 20 });
    choice.addOptionToPage('no', third, { x: 60, y: 20, width: 20, height: 20 });
    first.node.addAnnot(
      doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [0, 0, 50, 50],
          Dest: [third.ref, PDFName.of('Fit')],
        })
      )
    );
  }
  return doc;
}

/** Opens for everybody, but only its owner may change it: many official files are like this. */
async function restricted(objectStreams: boolean): Promise<Uint8Array> {
  const doc = await makeDoc();
  doc.encrypt({ ownerPassword: 'owner', userPassword: '', permissions: { modifying: false } });
  return doc.save({ useObjectStreams: objectStreams });
}

async function textOfPages(bytes: Uint8Array): Promise<string[]> {
  const doc = await loadPdfJsDocument(bytes);
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const { items } = await (await doc.getPage(i)).getTextContent();
    pages.push(items.map((item) => ('str' in item ? item.str : '')).join(''));
  }
  return pages;
}

const P = (n: number) => `Page number ${n}`;

describe('files that restrict what may be done with them', () => {
  for (const objectStreams of [false, true]) {
    it(`keep their content in every page operation (object streams: ${objectStreams})`, async () => {
      const locked = await restricted(objectStreams);
      expect(new TextDecoder('latin1').decode(locked)).toContain('/Encrypt');
      expect(await textOfPages(await movePageBytes(locked, 3, 1))).toEqual([P(3), P(1), P(2)]);
      expect(await textOfPages(await extractPagesBytes(locked, [2]))).toEqual([P(2)]);
      expect(await textOfPages(await rotatePageBytes(locked, 1, 90))).toEqual([P(1), P(2), P(3)]);
      expect(await textOfPages(await deletePageBytes(locked, 1))).toEqual([P(2), P(3)]);
      expect(await textOfPages(await duplicatePageBytes(locked, 2))).toEqual([P(1), P(2), P(2), P(3)]);
      expect(await textOfPages(await insertBlankPageBytes(locked, 1))).toEqual([P(1), '', P(2), P(3)]);
      const plain = await (await makeDoc()).save();
      expect(await textOfPages((await mergePdfFilesBytes(plain, [locked])).bytes)).toEqual(
        [1, 2, 3, 1, 2, 3].map(P)
      );
      // and what comes out can be worked on again
      const once = await rotatePageBytes(locked, 1, 90);
      expect(await textOfPages(await movePageBytes(once, 3, 1))).toEqual([P(3), P(1), P(2)]);
    });
  }

  it('a file that needs a password cannot be merged without it', async () => {
    const plain = await (await makeDoc()).save();
    const locked = await protectPdfBytes(plain, 'secret-123');
    await expect(mergePdfFilesBytes(plain, [locked])).rejects.toThrow();
    await expect(verifyPdfOutput(locked, 3)).rejects.toThrow();
    await verifyPdfOutput(locked, 3, 'secret-123');
  });
});

describe('moving a page', () => {
  it('gives the order the user asked for, whatever the direction', async () => {
    const bytes = await (await makeDoc()).save();
    expect(await textOfPages(await movePageBytes(bytes, 1, 3))).toEqual([P(2), P(3), P(1)]);
    expect(await textOfPages(await movePageBytes(bytes, 1, 2))).toEqual([P(2), P(1), P(3)]);
    expect(await textOfPages(await movePageBytes(bytes, 3, 2))).toEqual([P(1), P(3), P(2)]);
  });

  it('keeps the form and the links of the document', async () => {
    const bytes = await (await makeDoc({ form: true })).save();
    const moved = await loadPdfJsDocument(await movePageBytes(bytes, 3, 1));
    const fields = await extractAllFormFields(moved);
    expect(fields.map((f) => [f.pageNumber, f.fieldName])).toEqual([
      [1, 'choice'],
      [1, 'choice'],
      [2, 'name'],
      [3, 'city'],
    ]);
    expect(await moved.getFieldObjects()).not.toBeNull();
    const link = (await (await moved.getPage(2)).getAnnotations()).find((a) => a.subtype === 'Link');
    expect(await moved.getPageIndex(link!.dest[0])).toBe(0);
  });

  it('takes along what the page inherits from its group', async () => {
    const doc = await makeDoc();
    const root = doc.catalog.Pages();
    const pages = doc.getPages();
    root.set(PDFName.of('Rotate'), doc.context.obj(90));
    root.set(PDFName.of('MediaBox'), pages[0].node.MediaBox());
    for (const page of pages) page.node.delete(PDFName.of('MediaBox'));
    const moved = await PDFDocument.load(await movePageBytes(await doc.save(), 1, 3));
    expect(moved.getPages().map((p) => [p.getRotation().angle, p.getHeight()])).toEqual([
      [90, 301],
      [90, 301],
      [90, 301],
    ]);
  });
});

describe('answers in a form', () => {
  it('come back to their own field after pages were moved or duplicated', async () => {
    const original = await (await makeDoc({ form: true })).save();
    for (const change of [
      (b: Uint8Array) => movePageBytes(b, 3, 1),
      (b: Uint8Array) => movePageBytes(b, 1, 2),
      (b: Uint8Array) => duplicatePageBytes(b, 3),
      (b: Uint8Array) => deletePageBytes(b, 1),
    ]) {
      const changed = await change(original);
      const filled = (await extractAllFormFields(await loadPdfJsDocument(changed))).map((field, i) => ({
        ...field,
        id: `as it was before the pages changed ${i}`,
        value: field.fieldType === 'radio' ? field.radioButtonValue === 'no' : `answer ${field.fieldName}`,
      }));
      const reopened = await extractAllFormFields(await loadPdfJsDocument(changed));
      // numbers of objects change when a file is written: here every old one now belongs to another field
      const ids = reopened.map((f) => f.id);
      const saved = filled.map((f, i) => ({ ...f, id: ids[(i + 1) % ids.length] }));
      expect(mergeRestoredFormFields(reopened, saved).map((f) => f.value)).toEqual(
        filled.map((f) => f.value)
      );
    }
  });
});

describe('what is not in the document any more is not in the file', () => {
  /** The text of every stream in the file, also of those that nothing points to. */
  async function everythingIn(bytes: Uint8Array): Promise<string> {
    const doc = await PDFDocument.load(bytes);
    return doc.context
      .enumerateIndirectObjects()
      .map(([, object]) => {
        if (!(object instanceof PDFRawStream)) return '';
        const type = object.dict.get(PDFName.of('Type'))?.toString();
        if (type === '/ObjStm' || type === '/XRef') return '';
        return new TextDecoder('latin1').decode(decodePDFRawStream(object).decode());
      })
      .join('\n');
  }
  const hex = (text: string) => Buffer.from(text).toString('hex').toUpperCase();

  it('a deleted page is really gone', async () => {
    const bytes = await (await makeDoc()).save();
    expect(await everythingIn(bytes)).toContain(hex(P(2)));
    const after = await everythingIn(await deletePageBytes(bytes, 2));
    expect(after).toContain(hex(P(1)));
    expect(after).not.toContain(hex(P(2)));
  });

  it('extracted pages do not carry the pages that they link to', async () => {
    const bytes = await (await makeDoc({ form: true })).save();
    const extracted = await extractPagesBytes(bytes, [1]);
    const content = await everythingIn(extracted);
    expect(content).toContain(hex(P(1)));
    expect(content).not.toContain(hex(P(3)));
    expect(await textOfPages(await extractPagesBytes(bytes, [3, 1, 3]))).toEqual([P(3), P(1), P(3)]);
  });

  it('attachments and other things the document points to stay', async () => {
    const doc = await makeDoc();
    await doc.attach(new TextEncoder().encode('kept'), 'notes.txt');
    doc.setTitle('A title');
    const again = await PDFDocument.load(await movePageBytes(await doc.save(), 1, 2), {
      updateMetadata: false,
    });
    expect(again.getTitle()).toBe('A title');
    const files = again.catalog
      .lookup(PDFName.of('Names'), PDFDict)
      .lookup(PDFName.of('EmbeddedFiles'), PDFDict)
      .lookup(PDFName.of('Names'), PDFArray);
    expect(files.lookup(1, PDFDict).lookup(PDFName.of('F'), PDFString).decodeText()).toBe('notes.txt');
  });
});
