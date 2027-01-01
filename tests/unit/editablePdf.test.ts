import { describe, expect, it } from 'vitest';
import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  StandardFonts,
  degrees,
} from 'pdf-lib';
import {
  attachEditableMetadataToPdf,
  buildEditsEnvelope,
  extractEditablePdfState,
  hexToPdfRgb,
  mergeRestoredFormFields,
  NAMAT_ANNOT_PREFIX,
  NAMAT_EDITS_SCHEMA_VERSION,
  parseEditsEnvelope,
  visualBoxToPdfRect,
  visualToPdfPoint,
} from '../../src/services/editablePdf';
import { hasNamatEditsMarker, NAMAT_OVERLAY_KEY } from '../../src/services/editsMarker';
import type { PdfAnnotation, PdfFormField } from '../../src/types/pdf';

const SAMPLE_ANNOTATIONS: PdfAnnotation[] = [
  {
    id: 'rect-1',
    pageNumber: 1,
    type: 'rect',
    x: 0.1,
    y: 0.2,
    width: 0.3,
    height: 0.15,
    color: '#E11D48',
    opacity: 1,
    strokeWidth: 2,
    fontSize: 16,
    createdAt: 1000,
  },
  {
    id: 'arrow-1',
    pageNumber: 1,
    type: 'arrow',
    x: 0.2,
    y: 0.3,
    width: 0.4,
    height: 0.2,
    color: '#059669',
    opacity: 0.9,
    strokeWidth: 3,
    fontSize: 16,
    points: [
      { x: 0.2, y: 0.3 },
      { x: 0.6, y: 0.5 },
    ],
    createdAt: 1001,
  },
  {
    id: 'note-1',
    pageNumber: 1,
    type: 'note',
    x: 0.5,
    y: 0.1,
    width: 0.25,
    height: 0.2,
    color: '#F59E0B',
    opacity: 1,
    strokeWidth: 1,
    fontSize: 14,
    noteTitle: 'ملاحظة مهمة',
    text: 'يرجى المراجعة قبل الاعتماد',
    createdAt: 1002,
  },
  {
    id: 'pen-1',
    pageNumber: 1,
    type: 'pen',
    x: 0.1,
    y: 0.5,
    width: 0.2,
    height: 0.1,
    color: '#111318',
    opacity: 1,
    strokeWidth: 2,
    fontSize: 14,
    points: [
      { x: 0.1, y: 0.5 },
      { x: 0.2, y: 0.55 },
      { x: 0.3, y: 0.6 },
    ],
    createdAt: 1003,
  },
];

describe('editablePdf (Phase 2.2 standard /Annots + embedded JSON + clean restore)', () => {
  it('converts hex colors (3-digit and 6-digit) into normalized PDF RGB tuples', () => {
    expect(hexToPdfRgb('#FF0000')).toEqual([1, 0, 0]);
    expect(hexToPdfRgb('#0f0')).toEqual([0, 1, 0]);
    expect(hexToPdfRgb('#0000FF')).toEqual([0, 0, 1]);
  });

  it('maps normalized visual points to PDF bottom-left coordinates across all 4 rotations', () => {
    expect(visualToPdfPoint(0.25, 0.2, 400, 300, 0)).toEqual([100, 240]);
    // As PDF.js shows a turned page: its own corner 0,0 is at the top left when turned 90, opposite at 270.
    expect(visualToPdfPoint(0, 0, 400, 300, 90)).toEqual([0, 0]);
    expect(visualToPdfPoint(0, 0, 400, 300, 180)).toEqual([400, 0]);
    expect(visualToPdfPoint(0, 0, 400, 300, 270)).toEqual([400, 300]);
    const rect = visualBoxToPdfRect(0.1, 0.1, 0.4, 0.2, 400, 300, 90);
    expect(rect[0]).toBeLessThan(rect[2]);
    expect(rect[1]).toBeLessThan(rect[3]);
  });

  it('serializes and parses schema-versioned edits envelope and rejects invalid JSON/versions', () => {
    const env = buildEditsEnvelope(
      SAMPLE_ANNOTATIONS,
      [],
      { enabled: true, text: 'مسودة', color: '#E11D48', opacity: 0.2, fontSize: 48, diagonal: true },
      { enabled: true, position: 'bottom-center', format: 'arabic' },
      { title: 'عقد', author: 'نمط', subject: '', keywords: 'PDF' }
    );
    expect(env.schemaVersion).toBe(NAMAT_EDITS_SCHEMA_VERSION);
    const parsed = parseEditsEnvelope(JSON.stringify(env));
    expect(parsed?.annotations).toHaveLength(4);
    expect(parsed?.watermark.text).toBe('مسودة');
    expect(parseEditsEnvelope('{bad')).toBeNull();
    expect(parseEditsEnvelope(JSON.stringify({ schemaVersion: 99, app: 'namat-studio' }))).toBeNull();
  });

  it('puts saved answers back into the field with the same page and name, whatever its id is now', () => {
    const extracted: PdfFormField[] = [
      {
        id: 'f1',
        fieldName: 'fullName',
        pageNumber: 1,
        fieldType: 'text',
        x: 0.1,
        y: 0.1,
        width: 0.3,
        height: 0.05,
        value: '',
      },
      {
        id: 'new-id',
        fieldName: 'agree',
        pageNumber: 1,
        fieldType: 'checkbox',
        x: 0.1,
        y: 0.2,
        width: 0.05,
        height: 0.05,
        value: false,
      },
    ];
    const merged = mergeRestoredFormFields(extracted, [
      { id: 'f1', fieldName: 'fullName', pageNumber: 1, value: 'أحمد العلي' },
      { id: 'old-id', fieldName: 'agree', pageNumber: 1, value: true },
    ]);
    expect(merged[0].value).toBe('أحمد العلي');
    expect(merged[1].value).toBe(true);
  });

  it('round-trips standard PDF /Annots, embedded JSON, and strips /NamatOverlay streams cleanly on extract', async () => {
    const baseDoc = await PDFDocument.create();
    const font = await baseDoc.embedFont(StandardFonts.Helvetica);
    const page = baseDoc.addPage([400, 300]);
    page.drawText('Original body text', { x: 40, y: 200, size: 16, font });
    page.setRotation(degrees(90));
    const baseBytes = await baseDoc.save();

    // Plain PDFs have no marker and skip pdf-lib loading entirely.
    expect(hasNamatEditsMarker(baseBytes)).toBe(false);
    expect(await extractEditablePdfState(baseBytes)).toBeNull();

    // Attach overlay content stream + standard /Annots + JSON envelope.
    const doc = await PDFDocument.load(baseBytes);
    const p0 = doc.getPage(0);
    const overlayStream = doc.context.flateStream('q Q');
    overlayStream.dict.set(PDFName.of(NAMAT_OVERLAY_KEY), PDFBool.True);
    const overlayRef = doc.context.register(overlayStream);
    p0.node.addContentStream(overlayRef);

    await attachEditableMetadataToPdf(
      doc,
      SAMPLE_ANNOTATIONS,
      [],
      { enabled: true, text: 'سري', color: '#E11D48', opacity: 0.15, fontSize: 40, diagonal: true },
      { enabled: true, position: 'bottom-center', format: 'numeric' },
      { title: 'Report', author: 'Namat Studio', subject: 'Test', keywords: 'PDF' }
    );
    const savedBytes = await doc.save({ useObjectStreams: false });
    expect(hasNamatEditsMarker(savedBytes)).toBe(true);

    // Verify standard PDF /Annots were written with expected subtypes.
    const inspected = await PDFDocument.load(savedBytes);
    const annots = inspected.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray);
    expect(annots.size()).toBe(4);
    const subtypes = annots.asArray().map((ref) => {
      const dict = inspected.context.lookup(ref, PDFDict);
      // Without it PDF.js and poppler draw a highlight of their own over ours, a slanting one as an oval.
      const look = dict.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N'), PDFRawStream);
      expect(look.dict.lookup(PDFName.of('Resources'), PDFDict).has(PDFName.of('ExtGState'))).toBe(true);
      expect(dict.get(PDFName.of('NM'))?.toString()).toContain(NAMAT_ANNOT_PREFIX);
      return dict.get(PDFName.of('Subtype'))?.toString();
    });
    expect(subtypes).toEqual(['/Square', '/Line', '/Text', '/Ink']);

    // Extract and verify clean base PDF has overlay stream, namat-annot-*, and embedded JSON stripped.
    const extracted = await extractEditablePdfState(savedBytes);
    expect(extracted).not.toBeNull();
    expect(extracted!.envelope.annotations).toHaveLength(4);
    expect(extracted!.envelope.annotations[2].text).toBe('يرجى المراجعة قبل الاعتماد');
    expect(extracted!.envelope.watermark.text).toBe('سري');
    expect(hasNamatEditsMarker(extracted!.basePdfBytes)).toBe(false);

    const cleaned = await PDFDocument.load(extracted!.basePdfBytes);
    expect(cleaned.getPage(0).node.get(PDFName.of('Annots'))).toBeUndefined();
    const inspectedContents = inspected.getPage(0).node.Contents();
    const cleanedContents = cleaned.getPage(0).node.Contents();
    expect(inspectedContents instanceof PDFArray).toBe(true);
    const cleanedRefs =
      cleanedContents instanceof PDFArray
        ? cleanedContents.asArray()
        : cleanedContents
          ? [cleanedContents]
          : [];
    expect(cleanedRefs.length).toBe((inspectedContents as PDFArray).size() - 1);
    for (const ref of cleanedRefs) {
      const obj = cleaned.context.lookup(ref) as { dict?: { get: (k: unknown) => unknown } };
      expect(obj?.dict?.get(PDFName.of(NAMAT_OVERLAY_KEY))).toBeUndefined();
    }
  });
});
