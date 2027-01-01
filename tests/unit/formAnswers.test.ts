import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { writeFormAnswers, stampWidgets } from '../../src/services/formAnswers';
import { mergeRestoredFormFields } from '../../src/services/editablePdf';
import type { PdfFormField } from '../../src/types/pdf';

const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0)
);
const draw = async () => [{ x: 0, y: 0, width: 10, height: 10, png: PNG }];

const field = (patch: Partial<PdfFormField>): PdfFormField => ({
  id: 'f',
  fieldName: 'name',
  pageNumber: 1,
  fieldType: 'text',
  x: 50 / 600,
  y: (800 - 720) / 800,
  width: 200 / 600,
  height: 20 / 800,
  value: '',
  ...patch,
});

async function form(text = '') {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const name = doc.getForm().createTextField('name');
  if (text) name.setText(text);
  name.addToPage(page, { x: 50, y: 700, width: 200, height: 20 });
  return PDFDocument.load(await doc.save());
}

describe('the answers of a form', () => {
  it('are written where a field was changed, and nowhere else', async () => {
    const doc = await form('kept');
    const before = doc.getForm().getTextField('name').acroField.getWidgets()[0].getNormalAppearance();
    await writeFormAnswers(doc, [field({ value: 'kept' })], draw);
    expect(doc.getForm().getTextField('name').acroField.getWidgets()[0].getNormalAppearance()).toBe(before);
    const { written } = await writeFormAnswers(doc, [field({ value: 'سارة' })], draw);
    expect([...written]).toEqual(['f']);
    expect(doc.getForm().getTextField('name').getText()).toBe('سارة');
  });

  it('take the XFA form out, whose answers would be shown instead', async () => {
    const doc = await form();
    const acroForm = doc.catalog.getOrCreateAcroForm().dict;
    acroForm.set(PDFName.of('XFA'), PDFString.of('old'));
    acroForm.set(PDFName.of('NeedAppearances'), doc.context.obj(true));
    await writeFormAnswers(doc, [field({ value: 'new' })], draw);
    expect(acroForm.has(PDFName.of('XFA'))).toBe(false);
    expect(acroForm.has(PDFName.of('NeedAppearances'))).toBe(false);
  });

  it('are written and stamped on pages that were taken out of their document', async () => {
    const source = await form();
    const taken = await PDFDocument.create();
    const [page] = await taken.copyPages(source, [0]);
    taken.addPage(page);
    const doc = await PDFDocument.load(await taken.save());
    const { written } = await writeFormAnswers(doc, [field({ value: 'here' })], draw);
    expect([...written]).toEqual(['f']);
    await stampWidgets(doc);
    expect(doc.getPage(0).node.Resources()!.toString()).toContain('/Field');
  });

  it('are found on a page that is cut to a part away from its corner', async () => {
    const doc = await form();
    doc.getPage(0).setCropBox(40, 600, 400, 150);
    // Where the screen has it: in parts of the part that is seen.
    const seen = field({
      x: 10 / 400,
      y: (750 - 720) / 150,
      width: 200 / 400,
      height: 20 / 150,
      value: 'in',
    });
    const { written } = await writeFormAnswers(doc, [seen], draw);
    expect([...written]).toEqual(['f']);
  });

  it('that no box can be found for are left to the picture of the page', async () => {
    const { written } = await writeFormAnswers(await form(), [field({ fieldName: 'other' })], draw);
    expect(written.size).toBe(0);
  });
});

describe('which answer counts when a file is opened', () => {
  const open = (inFile: Partial<PdfFormField>, saved: { value: string | boolean; written?: string }) =>
    mergeRestoredFormFields([field(inFile)], [{ id: 'f', fieldName: 'name', pageNumber: 1, ...saved }])[0]
      .value;

  it('the file’s, when it is not what this app wrote into it', () => {
    expect(open({ value: 'theirs' }, { value: 'ours', written: 'ours' })).toBe('theirs');
    expect(open({ value: '' }, { value: 'ours', written: 'ours' })).toBe('');
    expect(open({ value: 'ours' }, { value: 'ours', written: 'ours' })).toBe('ours');
  });

  it('from a file of an older version: what was saved, unless a text was typed into the field since', () => {
    expect(open({ value: '' }, { value: 'ours' })).toBe('ours');
    expect(open({ value: 'default', defaultValue: 'default' }, { value: 'ours' })).toBe('ours');
    expect(open({ value: 'theirs' }, { value: 'ours' })).toBe('theirs');
    expect(open({ fieldType: 'checkbox', value: true }, { value: false })).toBe(false);
  });
});
