import type {
  PDFDict as Dict,
  PDFDocument,
  PDFPage,
  PDFRef,
  PDFStream as Stream,
  SaveOptions,
} from 'pdf-lib';
import type {
  PageNumberSettings,
  PdfAnnotation,
  PdfDocumentMetadata,
  PdfFormField,
  WatermarkSettings,
} from '../types/pdf';
import { getArrowEndpoints } from './annotationGeometry';
import { followFields, followMarks, type PagePlace, type PagePlaces } from './pagesMoved';
import {
  hasNamatEditsMarker,
  NAMAT_CATALOG_KEY,
  NAMAT_EDITS_FILENAME,
  NAMAT_OVERLAY_KEY,
} from './editsMarker';

export const NAMAT_EDITS_SCHEMA_VERSION = 1 as const;
export const NAMAT_ANNOT_PREFIX = 'namat-annot-';
/** The name of the shapeless font of the words under the marks (`hiddenText`). */
export const HIDDEN_FONT = 'NamatText';
/** In a page's dictionary: the number and turn it had when this app saved something on it, and when that was. */
export const NAMAT_PAGE_KEY = 'NamatPage';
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
  /** The pages say which ones they were (`NAMAT_PAGE_KEY`). Left out by older versions. */
  numbered?: boolean;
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
      numbered: parsed.numbered === true,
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

/** The watermark or the page numbers: something of ours is drawn on every page. */
const isOnEveryPage = ({ watermark, pageNumbers }: NamatEditsEnvelope): boolean =>
  (watermark.enabled && watermark.text.trim() !== '') || pageNumbers.enabled;

/**
 * Writes on each page that has something of ours which page it is, so that it can be followed, and so that what is
 * drawn on it is known as this save's own.
 */
function numberPages(
  doc: PDFDocument,
  envelope: NamatEditsEnvelope,
  PDFName: typeof import('pdf-lib').PDFName,
  PDFString: typeof import('pdf-lib').PDFString
): void {
  const ours = new Set([...envelope.annotations, ...envelope.formFields].map((item) => item.pageNumber));
  const all = isOnEveryPage(envelope);
  envelope.numbered = true;
  doc.getPages().forEach((page, index) => {
    page.node.delete(PDFName.of(NAMAT_PAGE_KEY));
    if (!all && !ours.has(index + 1)) return;
    const turn = ((page.getRotation().angle % 360) + 360) % 360;
    page.node.set(
      PDFName.of(NAMAT_PAGE_KEY),
      doc.context.obj([index + 1, turn, PDFString.of(envelope.savedAt)])
    );
  });
}

/**
 * Where the numbered pages of this save are now, from what they say themselves; `undefined` when no page says
 * anything. The key is taken from them: the next save writes it anew.
 */
function placesOfPages(
  doc: PDFDocument,
  savedAt: string,
  lib: Pick<typeof import('pdf-lib'), 'PDFName' | 'PDFString' | 'PDFNumber' | 'PDFArray'>
): PagePlaces | undefined {
  const { PDFName, PDFString, PDFNumber, PDFArray } = lib;
  const places = new Map<number, PagePlace[]>();
  let found = false;
  doc.getPages().forEach((page, index) => {
    const key = page.node.lookup(PDFName.of(NAMAT_PAGE_KEY));
    page.node.delete(PDFName.of(NAMAT_PAGE_KEY));
    if (!(key instanceof PDFArray) || key.size() < 3) return;
    const [number, turn, when] = [key.lookup(0), key.lookup(1), key.lookup(2)];
    if (!(number instanceof PDFNumber) || !(turn instanceof PDFNumber)) return;
    // A page taken over from another of our files carries that file's key.
    if (!(when instanceof PDFString) || when.decodeText() !== savedAt) return;
    found = true;
    const angle = (((page.getRotation().angle - turn.asNumber()) % 360) + 360) % 360;
    const list = places.get(number.asNumber()) ?? [];
    places.set(number.asNumber(), [...list, { page: index + 1, turn: angle }]);
  });
  return found ? places : undefined;
}

const isAnswered = (field: SavedFormFieldValue) => field.value !== false && String(field.value).trim() !== '';

/** The pages that our data has something drawn on. */
function drawnPages(envelope: NamatEditsEnvelope): Set<number> {
  const drawn = new Set<number>(envelope.annotations.map((a) => a.pageNumber));
  for (const field of envelope.formFields)
    if (isAnswered(field) && field.written === undefined) drawn.add(field.pageNumber);
  return drawn;
}

/** What is known of a page with a drawing of ours, in a file that does not number them. */
interface SignsOfPage {
  /** How far the page was turned when it was drawn on, read from the drawing; undefined where that cannot be told. */
  turnThen: number | undefined;
  /** Names of the form fields on it. */
  fields: ReadonlySet<string>;
}

/**
 * For a file of a version that did not number its pages, and whose pages another program changed: where they are now.
 * A page is known by the notes of its marks for other readers, whose names are found nowhere else, and a page of a
 * form also by the names of its fields, where one page alone has them all. Pages that are not known are left out.
 */
function placesBySigns(
  doc: PDFDocument,
  envelope: NamatEditsEnvelope,
  overlayPages: ReadonlyMap<number, SignsOfPage>,
  notePages: ReadonlyMap<string, number[]>
): PagePlaces | undefined {
  // With something of ours on every page, those that are not known would have it twice.
  if (isOnEveryPage(envelope)) return undefined;
  const places = new Map<number, PagePlace[]>();
  const taken = new Set<number>();
  for (const number of drawnPages(envelope)) {
    const marks = envelope.annotations.filter((a) => a.pageNumber === number && notePages.has(a.id));
    const names = envelope.formFields.filter((f) => f.pageNumber === number).map((f) => f.fieldName);
    const pages = [...overlayPages].filter(
      ([page, signs]) =>
        signs.turnThen !== undefined &&
        marks.every((mark) => notePages.get(mark.id)!.includes(page)) &&
        names.every((name) => signs.fields.has(name))
    );
    const known = marks.length > 0 || (names.length > 0 && pages.length === 1);
    if (!known || pages.length === 0 || pages.some(([page]) => taken.has(page))) continue;
    for (const [page] of pages) taken.add(page);
    places.set(
      number,
      pages.map(([page, { turnThen }]) => ({
        page,
        turn: (((doc.getPage(page - 1).getRotation().angle - turnThen!) % 360) + 360) % 360,
      }))
    );
  }
  return places.size > 0 ? places : undefined;
}

/** How far a page was turned when a picture was laid on it: by the second of the matrices before it is drawn. */
function turnOfDrawing(drawing: string): number | undefined {
  const before = drawing.slice(0, Math.max(0, drawing.search(/\/\S+ Do\b/)));
  const turn = [...before.matchAll(/(\S+) (\S+) \S+ \S+ \S+ \S+ cm\b/g)].map((m) => [+m[1], +m[2]])[1];
  if (!turn || !(Math.abs(Math.hypot(...turn) - 1) < 0.01)) return undefined;
  return (Math.round((Math.atan2(turn[1], turn[0]) * 2) / Math.PI) * 90 + 360) % 360;
}

/**
 * For a file of a version that did not number its pages: whether the pages still are the ones our data speaks of. The
 * pages with a drawing of ours must be those that have something in the data, and each mark's note for other readers
 * must lie on the page of the mark.
 */
function pagesStillMatch(
  doc: PDFDocument,
  envelope: NamatEditsEnvelope,
  overlayPages: Pick<ReadonlySet<number>, 'size' | 'has'>,
  notePages: ReadonlyMap<string, number[]>
): boolean {
  const drawn = drawnPages(envelope);
  if (isOnEveryPage(envelope)) doc.getPages().forEach((_, i) => drawn.add(i + 1));
  const same = drawn.size === overlayPages.size && [...drawn].every((page) => overlayPages.has(page));
  return (
    same &&
    envelope.annotations.every((a) => {
      const on = notePages.get(a.id);
      return !on || (on.length === 1 && on[0] === a.pageNumber);
    })
  );
}

/**
 * Attaches standard PDF `/Annots` (Highlight, Ink, Line with arrow endings, Square, Circle, Text,
 * FreeText) for external reader interoperability, plus the schema-versioned Namat Studio JSON file.
 * Annotations carry an empty normal appearance stream so PDF viewers list them in their comments
 * pane without double-drawing over the crisp Arabic/vector overlay layer. PDF.js (Firefox) and poppler
 * take the appearance of a highlight only if its resources have an `ExtGState`, and draw their own over
 * ours otherwise.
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
    Resources: pdfDoc.context.obj({ ExtGState: { G0: { Type: 'ExtGState', BM: 'Multiply' } } }),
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
  numberPages(pdfDoc, envelope, PDFName, PDFString);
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
  /**
   * Another program changed the pages of a file that does not say which was which: its marks stay as they are drawn,
   * and the data about them is not used.
   */
  pagesChanged?: boolean;
  /** Pages with marks from another of our files were put into this one. Those marks too stay as they are drawn. */
  othersKept?: boolean;
  /** Another program wrote the file after this app saved it, by the file's own account. */
  changedSince: boolean;
}

/**
 * Checks whether a PDF contains an embedded `namat-studio-edits.v1.json` payload. If so, extracts
 * the edits and returns a clean `basePdfBytes` with the tagged `/NamatOverlay` content streams,
 * `namat-annot-*` entries, and embedded JSON stripped so the document can be edited and re-saved
 * non-destructively on any device.
 *
 * Only what the data speaks of is taken off: everything else that is drawn on the pages stays on them, whoever drew it.
 * With `asSeen` that is everything.
 */
export async function extractEditablePdfState(
  bytes: Uint8Array,
  password = '',
  asSeen = false
): Promise<ExtractedEditablePdf | null> {
  if (!hasNamatEditsMarker(bytes)) return null;

  const {
    PDFArray,
    PDFDict,
    PDFDocument,
    PDFHexString,
    PDFName,
    PDFNumber,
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

  let places = placesOfPages(pdfDoc, envelope.savedAt, { PDFName, PDFString, PDFNumber, PDFArray });
  /** What is drawn by a stream of ours; null for any other stream. pdf-lib's own save and restore are ours too. */
  const drawingIn = (ref: unknown): string | null => {
    const stream = pdfDoc.context.lookup(ref as PDFRef | undefined);
    if (!(stream instanceof PDFStream) || !stream.dict.has(PDFName.of(NAMAT_OVERLAY_KEY))) return null;
    return stream instanceof PDFRawStream
      ? new TextDecoder('latin1').decode(decodePDFRawStream(stream).decode())
      : '';
  };
  const contentOf = (page: PDFPage) => {
    const contents = page.node.Contents();
    return contents instanceof PDFArray ? contents.asArray() : [page.node.get(PDFName.of('Contents'))];
  };
  /** The whole name of the field that a box belongs to. */
  const nameOfField = (box: Dict): string => {
    const parts: string[] = [];
    for (let at: Dict | undefined = box, deep = 0; at && deep < 32; deep++) {
      const part = at.lookup(PDFName.of('T'));
      if (part instanceof PDFString || part instanceof PDFHexString) parts.unshift(part.decodeText());
      at = at.lookupMaybe(PDFName.of('Parent'), PDFDict);
    }
    return parts.join('.');
  };
  const isDrawnOn = (page: PDFPage) => contentOf(page).some((ref) => / Do\b/.test(drawingIn(ref) ?? ''));
  let pagesChanged = asSeen;
  /** The pages with our marks were taken out, and nothing of them is left to speak of. */
  let gone = false;
  if (!places && !asSeen) {
    const overlayPages = new Map<number, SignsOfPage>();
    const notePages = new Map<string, number[]>();
    pdfDoc.getPages().forEach((page, index) => {
      const drawing = contentOf(page)
        .map((ref) => drawingIn(ref) ?? '')
        .find((d) => / Do\b/.test(d));
      const fields = new Set<string>();
      if (drawing) overlayPages.set(index + 1, { turnThen: turnOfDrawing(drawing), fields });
      const annots = pdfDoc.context.lookupMaybe(page.node.get(PDFName.of('Annots')), PDFArray);
      for (let i = 0; i < (annots?.size() ?? 0); i++) {
        const annot = pdfDoc.context.lookupMaybe(annots!.get(i), PDFDict);
        if (annot?.get(PDFName.of('Subtype')) === PDFName.of('Widget')) fields.add(nameOfField(annot));
        const name = annot?.get(PDFName.of('NM'));
        const nm = name instanceof PDFString || name instanceof PDFHexString ? name.decodeText() : '';
        if (!nm.startsWith(NAMAT_ANNOT_PREFIX)) continue;
        const id = nm.slice(NAMAT_ANNOT_PREFIX.length);
        notePages.set(id, [...(notePages.get(id) ?? []), index + 1]);
      }
    });
    gone = envelope.numbered === true && overlayPages.size === 0 && notePages.size === 0;
    if (!gone && !pagesStillMatch(pdfDoc, envelope, overlayPages, notePages)) {
      places = placesBySigns(pdfDoc, envelope, overlayPages, notePages);
      pagesChanged = !places;
    }
  }

  // Strip tagged `/NamatOverlay true` content streams (with the pictures they draw) and `namat-annot-*` entries from
  // every page of this save
  const ofThisSave = places && new Set([...places.values()].flat().map((place) => place.page));
  const staying: Stream[] = [];
  let othersKept = false;
  for (const [index, page] of pdfDoc.getPages().entries()) {
    const isOthers = Boolean(ofThisSave && !ofThisSave.has(index + 1)) && isDrawnOn(page);
    if (isOthers) othersKept = true;
    const refs = contentOf(page);
    const keptRefs = refs.filter((ref) => {
      const drawing = drawingIn(ref);
      if (drawing === null) return true;
      if (pagesChanged || isOthers) {
        staying.push(pdfDoc.context.lookup(ref, PDFStream));
        return true;
      }
      for (const [, picture] of drawing.matchAll(/\/(\S+) Do\b/g)) {
        page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict)?.delete(PDFName.of(picture));
      }
      // The font of the words under the marks goes with them.
      const fonts = page.node.Resources()?.lookupMaybe(PDFName.of('Font'), PDFDict);
      for (const [, used] of drawing.matchAll(/\/(\S+) [\d.]+ Tf\b/g)) {
        const font = fonts?.lookupMaybe(PDFName.of(used), PDFDict);
        if (font?.get(PDFName.of('BaseFont'))?.toString() === `/${HIDDEN_FONT}`)
          fonts!.delete(PDFName.of(used));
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

  // Part of the page from now on, not to be taken off again.
  for (const stream of staying) stream.dict.delete(PDFName.of(NAMAT_OVERLAY_KEY));

  pdfDoc.catalog.delete(PDFName.of(NAMAT_CATALOG_KEY));
  const basePdfBytes = await saveWithoutLeftovers(pdfDoc);
  if (pagesChanged || gone) {
    return {
      basePdfBytes,
      envelope: {
        ...envelope,
        annotations: [],
        formFields: [],
        watermark: { ...envelope.watermark, enabled: false },
        pageNumbers: { ...envelope.pageNumbers, enabled: false },
      },
      changedSince,
      pagesChanged,
    };
  }
  const followed = places
    ? {
        ...envelope,
        annotations: followMarks(envelope.annotations, places),
        formFields: followFields(envelope.formFields, places),
      }
    : envelope;
  return { basePdfBytes, envelope: followed, changedSince, othersKept };
}
