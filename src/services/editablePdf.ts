import type { PDFDocument } from 'pdf-lib';
import type {
  PageNumberSettings,
  PdfAnnotation,
  PdfDocumentMetadata,
  PdfFormField,
  WatermarkSettings,
} from '../types/pdf';
import { getArrowEndpoints } from './annotationGeometry';

export const NAMAT_EDITS_FILENAME = 'namat-studio-edits.v1.json';
export const NAMAT_EDITS_SCHEMA_VERSION = 1 as const;
export const NAMAT_ANNOT_PREFIX = 'namat-annot-';
export const NAMAT_OVERLAY_KEY = 'NamatOverlay';
export const NAMAT_CATALOG_KEY = 'NamatEdits';

export interface SavedFormFieldValue {
  id: string;
  fieldName: string;
  pageNumber: number;
  value: string | boolean;
}

export interface NamatEditsEnvelope {
  schemaVersion: typeof NAMAT_EDITS_SCHEMA_VERSION;
  app: 'namat-studio';
  savedAt: string;
  annotations: PdfAnnotation[];
  formFields: SavedFormFieldValue[];
  watermark: WatermarkSettings;
  pageNumbers: PageNumberSettings;
  metadata: PdfDocumentMetadata;
}

function containsAscii(bytes: Uint8Array, needle: string): boolean {
  const nLen = needle.length;
  if (bytes.length < nLen) return false;
  const first = needle.charCodeAt(0);
  outer: for (let i = 0; i <= bytes.length - nLen; i++) {
    if (bytes[i] !== first) continue;
    for (let j = 1; j < nLen; j++) {
      if (bytes[i + j] !== needle.charCodeAt(j)) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * Fast ASCII marker check on raw PDF bytes so opening ordinary PDFs never has to download the lazy
 * `pdf-lib` chunk just to check whether an embedded Namat Studio edits payload is present.
 */
export function hasNamatEditsMarker(bytes: Uint8Array): boolean {
  return containsAscii(bytes, `/${NAMAT_CATALOG_KEY}`) || containsAscii(bytes, NAMAT_EDITS_FILENAME);
}

/** Converts a CSS hex color (`#RRGGBB` or `#RGB`) into normalized PDF RGB components [0..1]. */
export function hexToPdfRgb(hex: string): [number, number, number] {
  const clean = (hex || '#111318').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return [0.07, 0.07, 0.09];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

/**
 * Converts a normalized point `(nx, ny)` in visual top-left space (0..1) into unrotated PDF page
 * bottom-left coordinates (in points), respecting the page's `/Rotate` angle (0 / 90 / 180 / 270).
 */
export function visualToPdfPoint(
  nx: number,
  ny: number,
  pageWidthPt: number,
  pageHeightPt: number,
  angleDeg: number
): [number, number] {
  const angle = ((angleDeg % 360) + 360) % 360;
  if (angle === 90) {
    return [ny * pageWidthPt, (1 - nx) * pageHeightPt];
  }
  if (angle === 180) {
    return [(1 - nx) * pageWidthPt, ny * pageHeightPt];
  }
  if (angle === 270) {
    return [(1 - ny) * pageWidthPt, nx * pageHeightPt];
  }
  return [nx * pageWidthPt, (1 - ny) * pageHeightPt];
}

/** Builds a PDF `/Rect [llx, lly, urx, ury]` from a normalized visual bounding box. */
export function visualBoxToPdfRect(
  x: number,
  y: number,
  width: number,
  height: number,
  pageWidthPt: number,
  pageHeightPt: number,
  angleDeg: number
): [number, number, number, number] {
  const corners = [
    visualToPdfPoint(x, y, pageWidthPt, pageHeightPt, angleDeg),
    visualToPdfPoint(x + width, y, pageWidthPt, pageHeightPt, angleDeg),
    visualToPdfPoint(x, y + height, pageWidthPt, pageHeightPt, angleDeg),
    visualToPdfPoint(x + width, y + height, pageWidthPt, pageHeightPt, angleDeg),
  ];
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export function buildEditsEnvelope(
  annotations: PdfAnnotation[],
  formFields: PdfFormField[],
  watermark: WatermarkSettings,
  pageNumbers: PageNumberSettings,
  metadata: PdfDocumentMetadata
): NamatEditsEnvelope {
  return {
    schemaVersion: NAMAT_EDITS_SCHEMA_VERSION,
    app: 'namat-studio',
    savedAt: new Date().toISOString(),
    annotations,
    formFields: formFields.map((f) => ({
      id: f.id,
      fieldName: f.fieldName,
      pageNumber: f.pageNumber,
      value: f.value,
    })),
    watermark,
    pageNumbers,
    metadata,
  };
}

export function parseEditsEnvelope(raw: string): NamatEditsEnvelope | null {
  try {
    const parsed = JSON.parse(raw) as Partial<NamatEditsEnvelope>;
    if (!parsed || parsed.schemaVersion !== NAMAT_EDITS_SCHEMA_VERSION || parsed.app !== 'namat-studio') {
      return null;
    }
    if (!Array.isArray(parsed.annotations)) return null;
    return {
      schemaVersion: NAMAT_EDITS_SCHEMA_VERSION,
      app: 'namat-studio',
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
      annotations: parsed.annotations,
      formFields: Array.isArray(parsed.formFields) ? parsed.formFields : [],
      watermark: parsed.watermark ?? {
        enabled: false,
        text: '',
        color: '#2563eb',
        opacity: 0.16,
        fontSize: 48,
        diagonal: true,
      },
      pageNumbers: parsed.pageNumbers ?? {
        enabled: false,
        position: 'bottom-center',
        format: 'arabic',
      },
      metadata: parsed.metadata ?? { title: '', author: '', subject: '', keywords: '' },
    };
  } catch {
    return null;
  }
}

/**
 * Merges saved form field values back into the freshly extracted PDF AcroForm fields, matching by id
 * or `(pageNumber, fieldName)`.
 */
export function mergeRestoredFormFields(
  extracted: PdfFormField[],
  saved: SavedFormFieldValue[]
): PdfFormField[] {
  if (saved.length === 0) return extracted;
  const byId = new Map(saved.map((s) => [s.id, s]));
  const byNameAndPage = new Map(saved.map((s) => [`${s.pageNumber}::${s.fieldName}`, s]));
  return extracted.map((field) => {
    const match = byId.get(field.id) ?? byNameAndPage.get(`${field.pageNumber}::${field.fieldName}`);
    return match !== undefined ? { ...field, value: match.value } : field;
  });
}

/**
 * Attaches standard PDF `/Annots` (Highlight, Ink, Line with arrow endings, Square, Circle, Text,
 * FreeText) for external reader interoperability, plus the schema-versioned Namat Studio JSON file.
 * Annotations carry an empty normal appearance stream so PDF viewers list them in their comments
 * pane without double-drawing over the crisp Arabic/vector overlay layer.
 */
export async function attachEditableMetadataToPdf(
  pdfDoc: PDFDocument,
  annotations: PdfAnnotation[],
  formFields: PdfFormField[],
  watermark: WatermarkSettings,
  pageNumbers: PageNumberSettings,
  metadata: PdfDocumentMetadata
): Promise<void> {
  const { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFString } = await import('pdf-lib');

  const emptyAp = pdfDoc.context.formXObject([], {
    BBox: pdfDoc.context.obj([0, 0, 1, 1]),
  });
  const emptyApRef = pdfDoc.context.register(emptyAp);
  const apDict = pdfDoc.context.obj({ N: emptyApRef });

  const pages = pdfDoc.getPages();
  for (let i = 0; i < pages.length; i++) {
    const pageNumber = i + 1;
    const page = pages[i];
    const pageAnns = annotations.filter((a) => a.pageNumber === pageNumber);
    if (pageAnns.length === 0) continue;

    const { width, height } = page.getSize();
    const angle = page.getRotation().angle;

    const existingRef = page.node.get(PDFName.of('Annots'));
    const existingArray = pdfDoc.context.lookupMaybe(existingRef, PDFArray);
    const annotsList = existingArray ? existingArray.asArray().slice() : [];

    for (const ann of pageAnns) {
      const rect = visualBoxToPdfRect(ann.x, ann.y, ann.width, ann.height, width, height, angle);
      const [r, g, b] = hexToPdfRgb(ann.color);

      let subtype = 'Square';
      if (ann.type === 'highlight')
        subtype =
          ann.markStyle === 'underline'
            ? 'Underline'
            : ann.markStyle === 'strikeout'
              ? 'StrikeOut'
              : 'Highlight';
      else if (ann.type === 'pen') subtype = 'Ink';
      else if (ann.type === 'arrow') subtype = 'Line';
      else if (ann.type === 'circle') subtype = 'Circle';
      else if (ann.type === 'note') subtype = 'Text';
      else if (ann.type === 'text') subtype = 'FreeText';

      const dict = PDFDict.withContext(pdfDoc.context);
      dict.set(PDFName.of('Type'), PDFName.of('Annot'));
      dict.set(PDFName.of('Subtype'), PDFName.of(subtype));
      dict.set(PDFName.of('Rect'), pdfDoc.context.obj(rect));
      dict.set(PDFName.of('NM'), PDFString.of(`${NAMAT_ANNOT_PREFIX}${ann.id}`));
      dict.set(PDFName.of('C'), pdfDoc.context.obj([r, g, b]));
      dict.set(PDFName.of('CA'), PDFNumber.of(ann.opacity));
      dict.set(PDFName.of('F'), PDFNumber.of(4)); // Print flag
      dict.set(PDFName.of('AP'), apDict);

      if (ann.text) {
        dict.set(PDFName.of('Contents'), PDFHexString.fromText(ann.text));
      }
      if (ann.noteTitle) {
        dict.set(PDFName.of('T'), PDFHexString.fromText(ann.noteTitle));
      }

      if (ann.type === 'highlight') {
        const [llx, lly, urx, ury] = rect;
        dict.set(PDFName.of('QuadPoints'), pdfDoc.context.obj([llx, ury, urx, ury, llx, lly, urx, lly]));
      } else if (ann.type === 'arrow') {
        const { start, end } = getArrowEndpoints(ann);
        const [x1, y1] = visualToPdfPoint(start.x, start.y, width, height, angle);
        const [x2, y2] = visualToPdfPoint(end.x, end.y, width, height, angle);
        dict.set(PDFName.of('L'), pdfDoc.context.obj([x1, y1, x2, y2]));
        dict.set(PDFName.of('LE'), pdfDoc.context.obj([PDFName.of('None'), PDFName.of('OpenArrow')]));
      } else if (ann.type === 'pen' && ann.points && ann.points.length >= 2) {
        const strokeCoords: number[] = [];
        for (const pt of ann.points) {
          const [px, py] = visualToPdfPoint(pt.x, pt.y, width, height, angle);
          strokeCoords.push(px, py);
        }
        dict.set(PDFName.of('InkList'), pdfDoc.context.obj([strokeCoords]));
      }

      annotsList.push(pdfDoc.context.register(dict));
    }

    page.node.set(PDFName.of('Annots'), pdfDoc.context.obj(annotsList));
  }

  const envelope = buildEditsEnvelope(annotations, formFields, watermark, pageNumbers, metadata);
  const jsonBytes = new TextEncoder().encode(JSON.stringify(envelope));
  await pdfDoc.attach(jsonBytes, NAMAT_EDITS_FILENAME, {
    mimeType: 'application/json',
    description: 'Namat Studio editable annotations and document settings',
  });
  pdfDoc.catalog.set(PDFName.of(NAMAT_CATALOG_KEY), PDFName.of('v1'));
}

export interface ExtractedEditablePdf {
  basePdfBytes: Uint8Array;
  envelope: NamatEditsEnvelope;
}

/**
 * Checks whether a PDF contains an embedded `namat-studio-edits.v1.json` payload. If so, extracts
 * the edits and returns a clean `basePdfBytes` with the tagged `/NamatOverlay` content streams,
 * `namat-annot-*` entries, and embedded JSON stripped so the document can be edited and re-saved
 * non-destructively on any device.
 */
export async function extractEditablePdfState(
  bytes: Uint8Array,
  password?: string
): Promise<ExtractedEditablePdf | null> {
  if (!hasNamatEditsMarker(bytes)) return null;

  const {
    PDFArray,
    PDFDict,
    PDFDocument,
    PDFHexString,
    PDFName,
    PDFRawStream,
    PDFStream,
    PDFString,
    decodePDFRawStream,
  } = await import('pdf-lib');

  const loadOpts = password ? { password } : { ignoreEncryption: true };
  const pdfDoc = await PDFDocument.load(bytes, loadOpts as Parameters<typeof PDFDocument.load>[1]);

  const namesDict = pdfDoc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  const embeddedFiles = namesDict?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
  const namesArr = embeddedFiles?.lookupMaybe(PDFName.of('Names'), PDFArray);
  if (!namesArr) return null;

  let jsonText: string | null = null;
  let matchIndex = -1;

  for (let i = 0; i + 1 < namesArr.size(); i += 2) {
    const nameObj = namesArr.lookup(i);
    const entryName =
      nameObj instanceof PDFString || nameObj instanceof PDFHexString ? nameObj.decodeText() : '';
    if (entryName !== NAMAT_EDITS_FILENAME) continue;

    const fileSpec = namesArr.lookupMaybe(i + 1, PDFDict);
    const efDict = fileSpec?.lookupMaybe(PDFName.of('EF'), PDFDict);
    const streamObj = efDict?.lookup(PDFName.of('F'));
    let rawBytes: Uint8Array | null = null;
    if (streamObj instanceof PDFRawStream) {
      rawBytes = decodePDFRawStream(streamObj).decode();
    } else if (streamObj instanceof PDFStream) {
      rawBytes = streamObj.getContents();
    }
    if (rawBytes) {
      jsonText = new TextDecoder('utf-8').decode(rawBytes);
      matchIndex = i;
      break;
    }
  }

  if (!jsonText) return null;
  const envelope = parseEditsEnvelope(jsonText);
  if (!envelope) return null;

  // Remove the Namat edits attachment entry from EmbeddedFiles
  if (matchIndex >= 0 && embeddedFiles) {
    const keptNames = [];
    for (let i = 0; i + 1 < namesArr.size(); i += 2) {
      if (i === matchIndex) continue;
      keptNames.push(namesArr.get(i), namesArr.get(i + 1));
    }
    if (keptNames.length === 0) {
      namesDict?.delete(PDFName.of('EmbeddedFiles'));
    } else {
      embeddedFiles.set(PDFName.of('Names'), pdfDoc.context.obj(keptNames));
    }
  }

  // Strip tagged `/NamatOverlay true` content streams and `namat-annot-*` entries from every page
  for (const page of pdfDoc.getPages()) {
    const contents = page.node.Contents();
    if (contents instanceof PDFArray) {
      const keptRefs = [];
      for (let idx = 0; idx < contents.size(); idx++) {
        const ref = contents.get(idx);
        const obj = pdfDoc.context.lookup(ref);
        const isOverlay =
          (obj instanceof PDFStream || obj instanceof PDFRawStream) &&
          obj.dict.get(PDFName.of(NAMAT_OVERLAY_KEY))?.toString() === 'true';
        if (!isOverlay) keptRefs.push(ref);
      }
      if (keptRefs.length === 0) {
        page.node.delete(PDFName.of('Contents'));
      } else if (keptRefs.length === 1) {
        page.node.set(PDFName.of('Contents'), keptRefs[0]);
      } else {
        page.node.set(PDFName.of('Contents'), pdfDoc.context.obj(keptRefs));
      }
    } else if (contents) {
      const obj = pdfDoc.context.lookup(contents);
      const isOverlay =
        (obj instanceof PDFStream || obj instanceof PDFRawStream) &&
        obj.dict.get(PDFName.of(NAMAT_OVERLAY_KEY))?.toString() === 'true';
      if (isOverlay) page.node.delete(PDFName.of('Contents'));
    }

    const annotsRef = page.node.get(PDFName.of('Annots'));
    const annotsArr = pdfDoc.context.lookupMaybe(annotsRef, PDFArray);
    if (annotsArr) {
      const keptAnnots = [];
      for (let idx = 0; idx < annotsArr.size(); idx++) {
        const ref = annotsArr.get(idx);
        const dict = pdfDoc.context.lookupMaybe(ref, PDFDict);
        const nmObj = dict?.get(PDFName.of('NM'));
        const nm = nmObj instanceof PDFString || nmObj instanceof PDFHexString ? nmObj.decodeText() : '';
        if (nm.startsWith(NAMAT_ANNOT_PREFIX)) continue;
        keptAnnots.push(ref);
      }
      if (keptAnnots.length === 0) {
        page.node.delete(PDFName.of('Annots'));
      } else {
        page.node.set(PDFName.of('Annots'), pdfDoc.context.obj(keptAnnots));
      }
    }
  }

  pdfDoc.catalog.delete(PDFName.of(NAMAT_CATALOG_KEY));
  const basePdfBytes = await pdfDoc.save();
  return { basePdfBytes, envelope };
}
