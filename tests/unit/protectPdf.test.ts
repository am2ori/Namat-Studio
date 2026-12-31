import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { createBlankPdfDocumentBytes, protectPdfBytes } from '../../src/services/pdfWriter';

describe('protectPdfBytes', () => {
  it('writes an encrypted PDF that is still a PDF', async () => {
    const plain = await createBlankPdfDocumentBytes();
    const locked = await protectPdfBytes(plain, 'secret-123');
    const text = new TextDecoder('latin1').decode(locked);
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('/Encrypt');
    expect(new TextDecoder('latin1').decode(plain)).not.toContain('/Encrypt');
  });

  it('locks the text of the document too, and gives it back with the password', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    await doc.attach(new TextEncoder().encode('content'), 'list of salaries.txt');
    doc.catalog.set(PDFName.of('Lang'), PDFString.of('ar-SA'));
    page.node.set(
      PDFName.of('Annots'),
      doc.context.obj([
        { Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 9, 9], Contents: PDFString.of('raise') },
      ])
    );
    const locked = await protectPdfBytes(await doc.save({ useObjectStreams: false }), 'secret-123');
    const raw = new TextDecoder('latin1').decode(locked);
    for (const word of ['salaries', 'ar-SA', 'raise']) {
      expect(raw).not.toContain(word);
      expect(raw.toLowerCase()).not.toContain(Buffer.from(word).toString('hex'));
      expect(raw).not.toContain(Buffer.from(word, 'utf16le').swap16().toString('hex').toUpperCase());
    }
    const open = await PDFDocument.load(locked, { password: 'secret-123' });
    expect(open.catalog.lookup(PDFName.of('Lang'), PDFString).asString()).toBe('ar-SA');
    expect(open.getAttachments().map((file) => file.name)).toEqual(['list of salaries.txt']);
    const [note] = open.getPage(0).node.Annots()!.asArray();
    expect(String(note)).toContain('raise');
  });

  it('refuses an empty password', async () => {
    const plain = await createBlankPdfDocumentBytes();
    await expect(protectPdfBytes(plain, '')).rejects.toThrow();
  });
});
