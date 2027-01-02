import { PDFDocument, PDFHexString, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { detailsOf, readDetails, withoutOldDefaults, writeDetails } from '../../src/services/docDetails';

const XMP = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF>
<rdf:Description rdf:about="" pdf:Keywords="tax, 2026" xmp:CreatorTool="Writer">
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">Income &amp; tax</rdf:li><rdf:li xml:lang="ar">الدخل</rdf:li></rdf:Alt></dc:title>
<dc:creator><rdf:Seq><rdf:li>Nora Hale</rdf:li><rdf:li>Peter Quill</rdf:li></rdf:Seq></dc:creator>
<dc:rights>ours</dc:rights></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

async function made(info: Record<string, string>, xmp = '') {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.addPage([200, 200]);
  for (const [key, value] of Object.entries(info)) {
    if (key === 'Title') doc.setTitle(value);
    if (key === 'Author') doc.setAuthor(value);
    if (key === 'Creator') doc.setCreator(value);
  }
  if (xmp) {
    const stream = doc.context.stream(new TextEncoder().encode(xmp), { Type: 'Metadata', Subtype: 'XML' });
    doc.catalog.set(PDFName.of('Metadata'), doc.context.register(stream));
  }
  return PDFDocument.load(await doc.save());
}
const packetOf = (doc: PDFDocument) =>
  new TextDecoder().decode(
    decodePDFRawStream(doc.catalog.lookup(PDFName.of('Metadata')) as PDFRawStream).decode()
  );
const reopened = async (doc: PDFDocument) => PDFDocument.load(await doc.save(), { updateMetadata: false });

describe('what a document says about itself', () => {
  it('is read from its information, and from its XMP packet where that is silent', () => {
    expect(detailsOf({ Title: 'عقد', Author: 7 }, XMP)).toEqual({
      title: 'عقد',
      author: 'Nora Hale, Peter Quill',
      subject: '',
      keywords: 'tax, 2026',
    });
    expect(detailsOf({}, XMP).title).toBe('Income & tax');
    expect(detailsOf({})).toEqual({ title: '', author: '', subject: '', keywords: '' });
  });

  it('stays as it is when nothing of it was changed', async () => {
    const doc = await made({ Title: 'Lease', Author: 'Nora Hale', Creator: 'Word' }, XMP);
    await writeDetails(doc, await readDetails(doc));
    const after = await reopened(doc);
    expect([after.getTitle(), after.getAuthor(), after.getCreator(), after.getProducer()]).toEqual([
      'Lease',
      'Nora Hale',
      'Word',
      'Namat Studio',
    ]);
    expect(packetOf(after)).toBe(XMP);
  });

  it('is changed in both places where the person changed it, and goes where it was emptied', async () => {
    const doc = await made({ Title: 'Lease', Author: 'Nora Hale' }, XMP);
    await writeDetails(doc, { title: 'عقد <1> & "2"', author: '', subject: 'Flat 4', keywords: 'a' });
    const after = await reopened(doc);
    expect(after.getTitle()).toBe('عقد <1> & "2"');
    expect(after.getAuthor()).toBeUndefined();
    expect(after.getSubject()).toBe('Flat 4');
    const packet = packetOf(after);
    expect(detailsOf({}, packet)).toMatchObject({ title: 'عقد <1> & "2"', author: '', keywords: 'a' });
    expect(packet).toContain('<dc:rights>ours</dc:rights>');
    expect(await readDetails(after)).toEqual({
      title: 'عقد <1> & "2"',
      author: '',
      subject: 'Flat 4',
      keywords: 'a',
    });
  });

  it('a strange value in the file does no harm', async () => {
    const doc = await made({});
    const info = doc.context.lookup(doc.context.trailerInfo.Info) as unknown as Map<PDFName, unknown> & {
      set(key: PDFName, value: unknown): void;
    };
    info.set(PDFName.of('Title'), PDFName.of('NotText'));
    info.set(PDFName.of('Author'), PDFHexString.fromText('\u0000Nora'));
    expect(await readDetails(doc)).toMatchObject({ title: '', author: 'Nora' });
    const silent = await made({});
    silent.context.trailerInfo.Info = undefined;
    await writeDetails(silent, { title: 'x', author: '', subject: '', keywords: '' });
    expect((await reopened(silent)).getTitle()).toBe('x');
  });

  it('what older versions put there by themselves is taken out, what a person wrote stays', () => {
    const old = {
      title: 'report',
      author: 'Umar Ali (umarali.cc)',
      subject: 'PDF Document',
      keywords: 'PDF, Namat Studio, ستوديو نمط',
    };
    expect(withoutOldDefaults({ ...old, keywords: 'PDF Namat Studio ستوديو نمط' })).toEqual({
      title: 'report',
      author: '',
      subject: '',
      keywords: '',
    });
    const own = { title: 'Lease', author: 'Nora Hale', subject: 's', keywords: 'k' };
    expect(withoutOldDefaults(old, own, 'report')).toEqual(own);
    expect(withoutOldDefaults({ ...old, author: 'Lea', title: 'Mine' }, own, 'report')).toEqual({
      ...own,
      author: 'Lea',
      title: 'Mine',
    });
    expect(withoutOldDefaults({ ...own, subject: 'PDF Document' })).toEqual({
      ...own,
      subject: 'PDF Document',
    });
  });
});
