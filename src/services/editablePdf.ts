import type { PDFDocument, PDFPage, PDFRef, SaveOptions } from 'pdf-lib';
import type {
  PageNumberSettings,
  PdfAnnotation,
  PdfDocumentMetadata,
  PdfFormField,
  WatermarkSettings,
} from '../types/pdf';
import { getArrowEndpoints } from './annotationGeometry';
import {
  hasNamatEditsMarker,
  NAMAT_CATALOG_KEY,
  NAMAT_EDITS_FILENAME,
  NAMAT_OVERLAY_KEY,
} from './editsMarker';

export const NAMAT_EDITS_SCHEMA_VERSION = 1 as const;
export const NAMAT_ANNOT_PREFIX = 'namat-annot-';
/** A value of a form field as it is compared with what the file holds: as the app reads it. */
export function comparableAnswer(value: string | boolean | undefined): string | boolean {
  return typeof value === 'boolean'
    ? value
    : String(value ?? '')
        .normalize('NFKC')
        .replace(/\r\n?/g, '\n');
}

export interface SavedFormFieldValue {
  /** What was written into the field itself; left out by versions that wrote nothing there. */
  written?: string | boolean;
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

/**
 * Writes a document without what nothing in it points to any more. pdf-lib keeps all of that: the drawing layer of the
 * save before, the content of deleted pages, the packed copy of every object it read. The file would grow each time it
 * is opened and saved, and would still hold what the user took out of it.
 */
export async function saveWithoutLeftovers(pdfDoc: PDFDocument, options?: SaveOptions): Promise<Uint8Array> {
  const { PDFArray, PDFDict, PDFInvalidObject, PDFRef, PDFStream } = await import('pdf-lib');
  await pdfDoc.flush(); // fonts and pictures that were added join the document now
  const { context } = pdfDoc;
  const used = new Set<PDFRef>();
  const waiting: unknown[] = Object.values(context.trailerInfo);
  while (waiting.length > 0) {
    const object = waiting.pop();
    if (object instanceof PDFRef) {
      if (used.has(object)) continue;
      used.add(object);
      waiting.push(context.lookup(object));
    } else if (object instanceof PDFStream) {
      waiting.push(object.dict);
    } else if (object instanceof PDFDict) {
      for (const value of object.values()) waiting.push(value);
    } else if (object instanceof PDFArray) {
      for (const value of object.asArray()) waiting.push(value);
    } else if (object instanceof PDFInvalidObject) {
      return pdfDoc.save(options); // what a damaged object points to cannot be told, so everything stays
    }
  }
  for (const [ref] of context.enumerateIndirectObjects()) {
    if (!used.has(ref)) context.delete(ref);
  }
  return pdfDoc.save(options);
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
    return [ny * pageWidthPt, nx * pageHeightPt];
  }
  if (angle === 180) {
    return [(1 - nx) * pageWidthPt, ny * pageHeightPt];
  }
  if (angle === 270) {
    return [(1 - ny) * pageWidthPt, (1 - nx) * pageHeightPt];
  }
  return [nx * pageWidthPt, (1 - ny) * pageHeightPt];
}

/**
 * The part of a page that is seen, in its own coordinates: the crop box cut by the media box, as PDF.js shows it
 * (`view`), also when a page takes them from its parent. It need not begin at 0,0. Everything put on a page is placed
 * and measured in this box.
 */
export function viewBoxOf(page: PDFPage): { x: number; y: number; width: number; height: number } {
  const normal = (box: { x: number; y: number; width: number; height: number }) => ({
    left: Math.min(box.x, box.x + box.width),
    bottom: Math.min(box.y, box.y + box.height),
    right: Math.max(box.x, box.x + box.width),
    top: Math.max(box.y, box.y + box.height),
  });
  const media = normal(page.getMediaBox());
  const crop = normal(page.getCropBox());
  const both = {
    left: Math.max(media.left, crop.left),
    bottom: Math.max(media.bottom, crop.bottom),
    right: Math.min(media.right, crop.right),
    top: Math.min(media.top, crop.top),
  };
  const seen = both.right > both.left && both.top > both.bottom ? both : media;
  return { x: seen.left, y: seen.bottom, width: seen.right - seen.left, height: seen.top - seen.bottom };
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
  metadata: PdfDocumentMetadata,
  /** Ids of the form fields whose value is also in the field itself. */
  inFields?: ReadonlySet<string>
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
      ...(inFields?.has(f.id) ? { written: comparableAnswer(f.value) } : {}),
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
 * Whether the value in the field was put there by someone else since this app saved the file. Where the file records
 * what was written into the field, anything else there is newer. Versions up to 2.2.6 wrote nothing into the fields: a
 * text there that is not the saved one is the form maker's own, unless the file was changed after that save.
 */
function fileGoesFirst(field: PdfFormField, saved: SavedFormFieldValue, changedSince: boolean): boolean {
  const inFile = comparableAnswer(field.value);
  if (saved.written !== undefined) return inFile !== comparableAnswer(saved.written);
  // Their tick boxes and lists are often set by the form's maker, so there what was saved counts.
  return (
    changedSince &&
    field.fieldType === 'text' &&
    inFile !== '' &&
    inFile !== comparableAnswer(field.defaultValue)
  );
}

/**
 * Puts the saved answers back into the fields just read from the PDF. A field is known by its page, its name, and which
 * of the fields with that name on the page it is (the buttons of one choice share a name). Its id does not tell: it is
 * the number of an object in the file, and another field can have it once the pages were changed.
 */
export function mergeRestoredFormFields(
  extracted: PdfFormField[],
  saved: SavedFormFieldValue[],
  changedSince = false
): PdfFormField[] {
  if (saved.length === 0) return extracted;
  const placeInDocument = () => {
    const seen = new Map<string, number>();
    return ({ pageNumber, fieldName }: Pick<PdfFormField, 'pageNumber' | 'fieldName'>) => {
      const name = `${pageNumber}::${fieldName}`;
      const nth = seen.get(name) ?? 0;
      seen.set(name, nth + 1);
      return `${name}::${nth}`;
    };
  };
  const placeOfSaved = placeInDocument();
  const answers = new Map(saved.map((s) => [placeOfSaved(s), s]));
  const placeOf = placeInDocument();
  return extracted.map((field) => {
    const answer = answers.get(placeOf(field));
    if (!answer || fileGoesFirst(field, answer, changedSince)) return field;
    return { ...field, value: answer.value };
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
  metadata: PdfDocumentMetadata,
  inFields?: ReadonlySet<string>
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

    const box = viewBoxOf(page);
    const { width, height } = box;
    const angle = page.getRotation().angle;
    /** A point of the seen part, in the page's coordinates. */
    const onPage = ([px, py]: [number, number]): [number, number] => [px + box.x, py + box.y];

    const existingRef = page.node.get(PDFName.of('Annots'));
    const existingArray = pdfDoc.context.lookupMaybe(existingRef, PDFArray);
    const annotsList = existingArray ? existingArray.asArray().slice() : [];

    for (const ann of pageAnns) {
      const inBox = visualBoxToPdfRect(ann.x, ann.y, ann.width, ann.height, width, height, angle);
      const rect = [...onPage([inBox[0], inBox[1]]), ...onPage([inBox[2], inBox[3]])] as const;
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
        const [x1, y1] = onPage(visualToPdfPoint(start.x, start.y, width, height, angle));
        const [x2, y2] = onPage(visualToPdfPoint(end.x, end.y, width, height, angle));
        dict.set(PDFName.of('L'), pdfDoc.context.obj([x1, y1, x2, y2]));
        dict.set(PDFName.of('LE'), pdfDoc.context.obj([PDFName.of('None'), PDFName.of('OpenArrow')]));
      } else if (ann.type === 'pen' && ann.points && ann.points.length >= 2) {
        const strokeCoords: number[] = [];
        for (const pt of ann.points) {
          const [px, py] = onPage(visualToPdfPoint(pt.x, pt.y, width, height, angle));
          strokeCoords.push(px, py);
        }
        dict.set(PDFName.of('InkList'), pdfDoc.context.obj([strokeCoords]));
      }

      annotsList.push(pdfDoc.context.register(dict));
    }

    page.node.set(PDFName.of('Annots'), pdfDoc.context.obj(annotsList));
  }

  const envelope = buildEditsEnvelope(annotations, formFields, watermark, pageNumbers, metadata, inFields);
  const jsonBytes = new TextEncoder().encode(JSON.stringify(envelope));
  await pdfDoc.attach(jsonBytes, NAMAT_EDITS_FILENAME, {
    mimeType: 'application/json',
    description: 'Namat Studio editable annotations and document settings',
  });
  pdfDoc.catalog.set(PDFName.of(NAMAT_CATALOG_KEY), PDFName.of('v1'));
}

const OWN_SAVE_TAKES = 60_000;

export interface ExtractedEditablePdf {
  basePdfBytes: Uint8Array;
  envelope: NamatEditsEnvelope;
  /** Another program wrote the file after this app saved it, by the file's own account. */
  changedSince: boolean;
}

/**
 * Checks whether a PDF contains an embedded `namat-studio-edits.v1.json` payload. If so, extracts
 * the edits and returns a clean `basePdfBytes` with the tagged `/NamatOverlay` content streams,
 * `namat-annot-*` entries, and embedded JSON stripped so the document can be edited and re-saved
 * non-destructively on any device.
 */
export async function extractEditablePdfState(
  bytes: Uint8Array,
  password = ''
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

  const pdfDoc = await PDFDocument.load(bytes, { password, updateMetadata: false });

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

  // The app itself puts the time a little before its save, or after it when the file is locked again.
  const changedSince =
    (pdfDoc.getModificationDate()?.getTime() ?? 0) > Date.parse(envelope.savedAt) + OWN_SAVE_TAKES;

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

  // The same file is also in the list of associated files, together with the ones of every save before it.
  const associated = pdfDoc.catalog.lookupMaybe(PDFName.of('AF'), PDFArray);
  for (let i = (associated?.size() ?? 0) - 1; associated && i >= 0; i--) {
    const spec = associated.lookup(i);
    const name = spec instanceof PDFDict ? spec.lookup(PDFName.of('F')) : undefined;
    const isOurs =
      (name instanceof PDFString || name instanceof PDFHexString) &&
      name.decodeText() === NAMAT_EDITS_FILENAME;
    if (isOurs) associated.remove(i);
  }
  if (associated?.size() === 0) pdfDoc.catalog.delete(PDFName.of('AF'));

  // Strip tagged `/NamatOverlay true` content streams (with the pictures they draw) and `namat-annot-*` entries from
  // every page
  for (const page of pdfDoc.getPages()) {
    const contents = page.node.Contents();
    const refs = contents instanceof PDFArray ? contents.asArray() : [page.node.get(PDFName.of('Contents'))];
    const keptRefs = refs.filter((ref) => {
      const stream = pdfDoc.context.lookup(ref);
      if (!(stream instanceof PDFStream) || !stream.dict.has(PDFName.of(NAMAT_OVERLAY_KEY))) return true;
      const drawing = stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : new Uint8Array();
      for (const [, picture] of new TextDecoder('latin1').decode(drawing).matchAll(/\/(\S+) Do\b/g)) {
        page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict)?.delete(PDFName.of(picture));
      }
      return false;
    });
    if (keptRefs.length === refs.length) {
      // nothing of ours on this page
    } else if (keptRefs.length === 0) {
      page.node.delete(PDFName.of('Contents'));
    } else {
      const [only] = keptRefs;
      page.node.set(
        PDFName.of('Contents'),
        keptRefs.length === 1 && only ? only : pdfDoc.context.obj(keptRefs)
      );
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
  const basePdfBytes = await saveWithoutLeftovers(pdfDoc);
  return { basePdfBytes, envelope, changedSince };
}
