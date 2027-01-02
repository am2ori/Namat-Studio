/** Files to merge and to extract from that ask, limit or sign. Their pages are told apart by their width. */
import * as lib from 'pdf-lib';

const N = (name: string) => lib.PDFName.of(name);

async function pages(widths: number[]) {
  const doc = await lib.PDFDocument.create();
  for (const width of widths) doc.addPage([width, 400]);
  return doc;
}

export const widths = (doc: lib.PDFDocument) => doc.getPages().map((page) => page.getWidth());

/** Asks for `password` before it opens. */
export async function locked(password: string, width: number) {
  const doc = await pages([width]);
  doc.encrypt({ userPassword: password, ownerPassword: 'the-owner' });
  return Buffer.from(await doc.save());
}

/** Opens without a question; only what may be done with it is limited. */
export async function limited(width: number) {
  const doc = await pages([width]);
  doc.encrypt({ userPassword: '', ownerPassword: 'the-owner', permissions: { modifying: false } });
  return Buffer.from(await doc.save());
}

/** One page with a signature that shows a blue box. */
export async function signed(width: number) {
  const doc = await pages([width]);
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
  doc.getPage(0).node.set(N('Annots'), context.obj([widget]));
  doc.catalog.set(N('AcroForm'), context.obj({ Fields: [widget], SigFlags: 3 }));
  return Buffer.from(await doc.save({ updateFieldAppearances: false }));
}

/** Five pages, 301 to 305 wide, with a text field on the third. */
export async function fivePages() {
  const doc = await pages([301, 302, 303, 304, 305]);
  const field = doc.getForm().createTextField('third');
  field.setText('on page three');
  field.addToPage(doc.getPage(2), { x: 40, y: 300, width: 200, height: 24 });
  return Buffer.from(await doc.save());
}
