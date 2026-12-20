import type { PDFArray, PDFContext, PDFDict, PDFRawStream, PDFRef } from 'pdf-lib';

const loadPdfLib = () => import('pdf-lib');

/**
 * Compress = make the pictures inside a PDF lighter. Large images are scaled down to a sensible size and saved
 * again as JPEG; text, fonts and vector drawings are not touched. Everything happens on the device.
 */
export type CompressionLevel = 'high' | 'balanced' | 'small';

/** `maxDimension`: longest side of a picture in pixels (larger ones are scaled down). `quality`: JPEG quality 0-1. */
export const COMPRESSION_LEVELS: Record<CompressionLevel, { maxDimension: number; quality: number }> = {
  high: { maxDimension: 2400, quality: 0.85 },
  balanced: { maxDimension: 1600, quality: 0.72 },
  small: { maxDimension: 1100, quality: 0.55 },
};

/** A picture handed to the rasteriser: the original JPEG file, or its raw 8-bit samples. */
export type ImageSource =
  | { kind: 'jpeg'; bytes: Uint8Array; width: number; height: number }
  | { kind: 'raw'; samples: Uint8Array; width: number; height: number; components: 1 | 3 };

/**
 * Turns a picture into a JPEG of the target size (null when it cannot). It needs a canvas, so the browser gives
 * it in (`platform/imageRaster.ts`); tests give a fake one.
 */
export type Rasterizer = (
  source: ImageSource,
  target: { width: number; height: number },
  quality: number
) => Promise<Uint8Array | null>;

export interface CompressResult {
  bytes: Uint8Array;
  before: number;
  after: number;
  /** Pictures that could be handled (and were large enough to matter). */
  imagesFound: number;
  /** Pictures that were replaced by a lighter version. */
  imagesShrunk: number;
}

/** What the person is told after a compression. */
export interface CompressionSummary {
  before: number;
  after: number;
  imagesFound: number;
  imagesShrunk: number;
  /** False when nothing worth saving was found (the file is already light) or the save was cancelled. */
  saved: boolean;
}

/** Pictures whose stream is smaller than this are left alone: there is nothing to gain. */
const MIN_STREAM_BYTES = 20_000;
/** A new version is used only when it is at least this much smaller than the old one. */
const MIN_SAVING = 0.1;

export interface JpegInfo {
  width: number;
  height: number;
  /** 1 = grey, 3 = colour (YCbCr / RGB), 4 = CMYK. */
  components: number;
  precision: number;
  /** EXIF orientation 1-8 (1 when absent). Browsers may rotate by it, PDF viewers do not. */
  orientation: number;
}

function readExifOrientation(b: Uint8Array, start: number, end: number): number | null {
  // "Exif\0\0" then a TIFF header
  if (end - start < 14 || b[start] !== 0x45 || b[start + 1] !== 0x78 || b[start + 2] !== 0x69) return null;
  const t = start + 6;
  const little = b[t] === 0x49;
  const u16 = (p: number) => (little ? b[p] | (b[p + 1] << 8) : (b[p] << 8) | b[p + 1]);
  const u32 = (p: number) =>
    little
      ? (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0
      : ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
  if (u16(t + 2) !== 42) return null;
  const ifd = t + u32(t + 4);
  if (ifd + 2 > end) return null;
  const count = u16(ifd);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > end) return null;
    if (u16(entry) === 0x0112) return u16(entry + 8);
  }
  return null;
}

/** Reads the size, colour type and orientation of a JPEG file from its headers, or null when it is not one. */
export function readJpegInfo(b: Uint8Array): JpegInfo | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let orientation = 1;
  let pos = 2;
  while (pos + 4 <= b.length) {
    if (b[pos] !== 0xff) {
      pos++;
      continue;
    }
    const marker = b[pos + 1];
    if (marker === 0xff) {
      pos++; // fill byte
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2; // markers without a length
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // end / scan data before any frame header
    const length = (b[pos + 2] << 8) | b[pos + 3];
    if (length < 2) return null;
    const segment = pos + 4;
    const segmentEnd = pos + 2 + length;
    if (segmentEnd > b.length) return null;
    if (marker === 0xe1) orientation = readExifOrientation(b, segment, segmentEnd) ?? orientation;
    const isFrameHeader =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrameHeader) {
      if (segmentEnd - segment < 6) return null;
      return {
        precision: b[segment],
        height: (b[segment + 1] << 8) | b[segment + 2],
        width: (b[segment + 3] << 8) | b[segment + 4],
        components: b[segment + 5],
        orientation,
      };
    }
    pos = segmentEnd;
  }
  return null;
}

/** The size a picture is brought to: its longest side is at most `maxDimension`, the shape is kept. */
export function targetImageSize(
  width: number,
  height: number,
  maxDimension: number
): { width: number; height: number } {
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** `2.4 MB` / `850 KB`, with the Arabic digits left as Latin ones so the unit never jumps in RTL text. */
export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** How much smaller, in whole percent (0 when it did not get smaller). */
export function percentSaved(before: number, after: number): number {
  if (before <= 0 || after >= before) return 0;
  return Math.round(((before - after) / before) * 100);
}

interface Candidate {
  ref: PDFRef;
  stream: PDFRawStream;
  source: ImageSource;
}

/** Colour channels (1 or 3) of a picture's colour space, or null for anything this tool does not handle. */
function colorComponents(lib: typeof import('pdf-lib'), context: PDFContext, dict: PDFDict): 1 | 3 | null {
  const space = dict.lookup(lib.PDFName.of('ColorSpace'));
  if (space instanceof lib.PDFName) {
    const name = space.decodeText();
    if (name === 'DeviceGray' || name === 'CalGray') return 1;
    if (name === 'DeviceRGB' || name === 'CalRGB') return 3;
    return null;
  }
  if (space instanceof lib.PDFArray) {
    const first = (space as PDFArray).lookup(0);
    if (first instanceof lib.PDFName && first.decodeText() === 'ICCBased') {
      const profile = context.lookup((space as PDFArray).get(1));
      if (profile instanceof lib.PDFRawStream) {
        const n = profile.dict.lookup(lib.PDFName.of('N'));
        if (n instanceof lib.PDFNumber && (n.asNumber() === 1 || n.asNumber() === 3)) {
          return n.asNumber() as 1 | 3;
        }
      }
    }
  }
  return null;
}

function filterNames(lib: typeof import('pdf-lib'), dict: PDFDict): string[] | null {
  const filter = dict.lookup(lib.PDFName.of('Filter'));
  if (filter === undefined) return [];
  if (filter instanceof lib.PDFName) return [filter.decodeText()];
  if (filter instanceof lib.PDFArray) {
    const names: string[] = [];
    for (let i = 0; i < filter.size(); i++) {
      const item = filter.lookup(i);
      if (!(item instanceof lib.PDFName)) return null;
      names.push(item.decodeText());
    }
    return names;
  }
  return null;
}

function numberEntry(lib: typeof import('pdf-lib'), dict: PDFDict, key: string): number | null {
  const value = dict.lookup(lib.PDFName.of(key));
  return value instanceof lib.PDFNumber ? value.asNumber() : null;
}

/** Looks at one object of the file: the picture to work on, or null when it is not a picture we can improve. */
function describeImage(
  lib: typeof import('pdf-lib'),
  context: PDFContext,
  ref: PDFRef,
  object: unknown
): Candidate | null {
  if (!(object instanceof lib.PDFRawStream)) return null;
  const stream = object;
  const { dict, contents } = stream;
  const subtype = dict.lookup(lib.PDFName.of('Subtype'));
  if (!(subtype instanceof lib.PDFName) || subtype.decodeText() !== 'Image') return null;
  if (contents.length < MIN_STREAM_BYTES) return null;

  // Pictures that act as stencils, carry transparency or an inverted range need more than a plain JPEG.
  for (const key of ['ImageMask', 'Mask', 'SMask', 'Decode']) {
    const entry = dict.lookup(lib.PDFName.of(key));
    if (entry !== undefined && !(entry instanceof lib.PDFBool && !entry.asBoolean())) return null;
  }

  const width = numberEntry(lib, dict, 'Width');
  const height = numberEntry(lib, dict, 'Height');
  if (!width || !height || width < 2 || height < 2) return null;
  const components = colorComponents(lib, context, dict);
  if (components === null) return null;
  const filters = filterNames(lib, dict);
  if (filters === null) return null;

  if (filters.length === 1 && filters[0] === 'DCTDecode') {
    const info = readJpegInfo(contents);
    if (!info || info.precision !== 8 || info.orientation !== 1) return null;
    if (info.components !== components || info.width !== width || info.height !== height) return null;
    return { ref, stream, source: { kind: 'jpeg', bytes: contents, width, height } };
  }

  if (filters.length === 1 && filters[0] === 'FlateDecode') {
    if ((numberEntry(lib, dict, 'BitsPerComponent') ?? 8) !== 8) return null;
    let samples: Uint8Array;
    try {
      samples = lib.decodePDFRawStream(stream).decode();
    } catch {
      return null;
    }
    if (samples.length !== width * height * components) return null;
    return { ref, stream, source: { kind: 'raw', samples, width, height, components } };
  }
  return null;
}

/** Makes the stream that replaces a picture: same entries, new size and data, now a plain 8-bit RGB JPEG. */
function replacementStream(
  lib: typeof import('pdf-lib'),
  old: PDFRawStream,
  jpeg: Uint8Array,
  size: { width: number; height: number }
): PDFRawStream {
  const dict = old.dict.clone();
  dict.set(lib.PDFName.of('Width'), lib.PDFNumber.of(size.width));
  dict.set(lib.PDFName.of('Height'), lib.PDFNumber.of(size.height));
  dict.set(lib.PDFName.of('ColorSpace'), lib.PDFName.of('DeviceRGB'));
  dict.set(lib.PDFName.of('BitsPerComponent'), lib.PDFNumber.of(8));
  dict.set(lib.PDFName.of('Filter'), lib.PDFName.of('DCTDecode'));
  dict.delete(lib.PDFName.of('DecodeParms'));
  dict.delete(lib.PDFName.of('DL'));
  return lib.PDFRawStream.of(dict, jpeg);
}

const yieldToBrowser = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Makes the pictures of a PDF lighter. Only pictures that are plain JPEG or plain 8-bit grey / RGB data are
 * touched, and one is replaced only when the new version is clearly smaller; everything else (text, fonts,
 * vector drawings, pictures with transparency or masks) stays exactly as it was. When no picture gets smaller the
 * original bytes are returned unchanged.
 */
export async function compressPdfBytes(
  pdfBytes: Uint8Array,
  level: CompressionLevel,
  rasterize: Rasterizer,
  onProgress?: (done: number, total: number) => void
): Promise<CompressResult> {
  const lib = await loadPdfLib();
  const { maxDimension, quality } = COMPRESSION_LEVELS[level];
  const doc = await lib.PDFDocument.load(pdfBytes, { updateMetadata: false });
  const { context } = doc;

  const candidates: Candidate[] = [];
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    const candidate = describeImage(lib, context, ref, object);
    if (candidate) candidates.push(candidate);
  }

  let shrunk = 0;
  for (let i = 0; i < candidates.length; i++) {
    const { ref, stream, source } = candidates[i];
    onProgress?.(i, candidates.length);
    await yieldToBrowser();
    try {
      const size = targetImageSize(source.width, source.height, maxDimension);
      const jpeg = await rasterize(source, size, quality);
      const oldSize = stream.contents.length;
      if (jpeg && jpeg.length > 0 && jpeg.length <= oldSize * (1 - MIN_SAVING)) {
        context.assign(ref, replacementStream(lib, stream, jpeg, size));
        shrunk++;
      }
    } catch {
      // a picture that cannot be handled keeps its original data
    }
  }
  onProgress?.(candidates.length, candidates.length);

  if (shrunk === 0) {
    return {
      bytes: pdfBytes,
      before: pdfBytes.length,
      after: pdfBytes.length,
      imagesFound: candidates.length,
      imagesShrunk: 0,
    };
  }
  const bytes = await doc.save({ updateFieldAppearances: false });
  return {
    bytes,
    before: pdfBytes.length,
    after: bytes.length,
    imagesFound: candidates.length,
    imagesShrunk: shrunk,
  };
}
