/**
 * Three pages: the first signed as this app saves a signature, the second a filled form with a tick, a choice and typed
 * words, the third left alone.
 */
import { PDFDocument } from 'pdf-lib';
import { attachEditableMetadataToPdf } from '../../src/services/editablePdf';
import type { PdfAnnotation } from '../../src/types/pdf';

const A4: [number, number] = [595, 842];

/** Where the things are, in parts of the page from its top left: left, top, right, bottom. */
export const SIGNATURE = [0.55, 0.8, 0.85, 0.9] as const;
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const FIELDS = { tick: box(60, 700, 40, 40), choice: box(60, 500, 200, 40), name: box(60, 300, 300, 40) };
export const ANSWERS = Object.values(FIELDS).map(
  (f) => [f.x / A4[0], 1 - (f.y + f.height) / A4[1], (f.x + f.width) / A4[0], 1 - f.y / A4[1]] as const
);

/** `ink` is the signature's picture. */
export async function signedForm(ink: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const [, second] = [1, 2, 3].map(() => doc.addPage(A4));
  const form = doc.getForm();
  const tick = form.createCheckBox('agree');
  tick.addToPage(second, FIELDS.tick);
  tick.check();
  const choice = form.createDropdown('city');
  choice.addOptions(['MMMMMMMM', 'Irbid']);
  choice.select('MMMMMMMM');
  choice.addToPage(second, FIELDS.choice);
  const name = form.createTextField('name');
  name.addToPage(second, FIELDS.name);
  name.setText('WWWWWWWW');

  const [left, top, right, bottom] = SIGNATURE;
  const signature: PdfAnnotation = {
    id: 'sig',
    type: 'signature',
    pageNumber: 1,
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
    imageDataUrl: ink,
    color: '#000000',
    opacity: 1,
    createdAt: 1,
  };
  await attachEditableMetadataToPdf(
    doc,
    [signature],
    [],
    { enabled: false, text: '', color: '#000000', opacity: 0.2, fontSize: 40, diagonal: true },
    { enabled: false, position: 'bottom-center', format: 'arabic' },
    { title: 'signed', author: '', subject: '', keywords: '' }
  );
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}
