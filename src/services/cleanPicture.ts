/**
 * Every picture that becomes a mark or a signature passes through here. A photo carries what the camera wrote into it
 * (where and when it was taken, with what), and a saved PDF holds the picture itself, so whoever gets the PDF could
 * read all of it. The picture is drawn anew: turned as it is meant to be seen, without anything but its pixels, and not
 * larger than a page needs.
 */
import { scaleWithin } from './canvasLimit';
import type { PdfAnnotation } from '../types/pdf';

export const LONGEST_SIDE = 2400;

/** The browser cannot read it: it is not a picture, or of a kind it does not know. */
export class UnreadablePictureError extends Error {
  constructor() {
    super('The picture cannot be read');
    this.name = 'UnreadablePictureError';
  }
}

function bytesOfDataUrl(dataUrl: string): Uint8Array {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function dataUrlOfBytes(type: string, bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return `data:${type};base64,${btoa(binary)}`;
}

const word = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const startsWith = (b: Uint8Array, at: number, text: string) =>
  [...text].every((c, i) => b[at + i] === c.charCodeAt(0));

/** A picture file taken apart: the parts that are only picture, and whether that is all the file holds. */
interface Parts {
  keep: Uint8Array[];
  plain: boolean;
  longestSide: number;
}

/**
 * A JPEG. Picture are: everything it needs to be decoded, the JFIF header, a colour profile (APP2, which also carries
 * pointers to further pictures, so only that kind of it) and Adobe's colour note. Not: every other application block,
 * comments, and whatever follows the end of the picture (phones put a second picture there). Null when it is not a
 * whole JPEG.
 */
function jpegParts(b: Uint8Array): Parts | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  const parts: Parts = { keep: [b.subarray(0, 2)], plain: true, longestSide: 0 };
  let at = 2;
  while (at + 1 < b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1];
    if (marker === 0xff) {
      at += 1; // fill byte
      continue;
    }
    if (marker === 0xd9) {
      parts.keep.push(b.subarray(at, at + 2));
      if (at + 2 !== b.length) parts.plain = false;
      return parts;
    }
    if (at + 4 > b.length) return null;
    let end = at + 2 + word(b, at + 2);
    const isApplication = marker >= 0xe0 && marker <= 0xef;
    const isPicture =
      marker !== 0xfe &&
      (!isApplication ||
        (marker === 0xe0 && startsWith(b, at + 4, 'JFIF\0')) ||
        (marker === 0xe2 && startsWith(b, at + 4, 'ICC_PROFILE\0')) ||
        (marker === 0xee && startsWith(b, at + 4, 'Adobe')));
    const isSize = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSize) parts.longestSide = Math.max(word(b, at + 5), word(b, at + 7));
    // After the start of a scan comes the compressed picture, up to the next marker that is not part of it.
    if (marker === 0xda) {
      while (
        end + 1 < b.length &&
        !(b[end] === 0xff && b[end + 1] !== 0 && (b[end + 1] < 0xd0 || b[end + 1] > 0xd7))
      )
        end += 1;
    }
    if (isPicture) parts.keep.push(b.subarray(at, end));
    else parts.plain = false;
    at = end;
  }
  return null;
}

const PICTURE_CHUNKS = new Set([
  'IHDR',
  'PLTE',
  'tRNS',
  'IDAT',
  'IEND',
  'sRGB',
  'gAMA',
  'cHRM',
  'iCCP',
  'sBIT',
  'pHYs',
]);

/** A PNG: the chunks of the picture itself, and nothing after its end. Null when it is not a whole PNG. */
function pngParts(b: Uint8Array): Parts | null {
  if (b[0] !== 0x89 || b[1] !== 0x50) return null;
  const parts: Parts = { keep: [b.subarray(0, 8)], plain: true, longestSide: 0 };
  for (let at = 8; at + 12 <= b.length;) {
    const length = b[at] * 0x1000000 + (b[at + 1] << 16) + word(b, at + 2);
    const type = String.fromCharCode(...b.subarray(at + 4, at + 8));
    const end = at + 12 + length;
    if (type === 'IHDR') parts.longestSide = Math.max(word(b, at + 10), word(b, at + 14));
    if (PICTURE_CHUNKS.has(type)) parts.keep.push(b.subarray(at, end));
    else parts.plain = false;
    if (type === 'IEND') {
      if (end !== b.length) parts.plain = false;
      return parts;
    }
    at = end;
  }
  return null;
}

const partsOf = (dataUrl: string): Parts | null => {
  const type = /^data:image\/(jpeg|png);base64,/.exec(dataUrl)?.[1];
  if (!type) return null;
  try {
    const bytes = bytesOfDataUrl(dataUrl);
    return type === 'jpeg' ? jpegParts(bytes) : pngParts(bytes);
  } catch {
    return null;
  }
};

/**
 * What a canvas hands out, with everything but the picture taken out of its bytes. Some engines (WebKit) write blocks of
 * their own into it (EXIF with colour space and size); what is kept is plain in every engine.
 */
export function plainDataUrl(dataUrl: string): string {
  const parts = partsOf(dataUrl);
  if (!parts || parts.plain) return dataUrl;
  const bytes = new Uint8Array(parts.keep.reduce((sum, p) => sum + p.length, 0));
  parts.keep.reduce((at, p) => (bytes.set(p, at), at + p.length), 0);
  return dataUrlOfBytes(dataUrl.slice(5, dataUrl.indexOf(';')), bytes);
}

/** False when nothing would be gained by drawing it anew. Anything that is not understood is drawn anew. */
export function needsCleaning(dataUrl: string): boolean {
  const parts = partsOf(dataUrl);
  return !parts || !parts.plain || parts.longestSide > LONGEST_SIDE;
}

/** A picture ready to be drawn, and what has to be let go of afterwards. */
interface Readable {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

async function read(blob: Blob): Promise<Readable> {
  try {
    const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  } catch {
    // Some kinds, SVG among them, are only read by a picture element. It runs no script and loads nothing from outside.
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      let { naturalWidth: width, naturalHeight: height } = image;
      if (!width || !height) throw new UnreadablePictureError();
      // A drawing has no pixels of its own: it is drawn large, so that it stays sharp in print.
      if (blob.type === 'image/svg+xml') {
        const large = LONGEST_SIDE / Math.max(width, height);
        width *= large;
        height *= large;
      }
      return { source: image, width, height, close: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
      throw new UnreadablePictureError();
    }
  }
}

/** How large a picture may be: its longest side in pixels, and the length of its data URL. */
export interface PictureLimits {
  longestSide: number;
  maxLength: number;
}

/** A signature is small on the page, and one kept text of a phone holds at most 1 MB. */
export const SIGNATURE_PICTURE: PictureLimits = { longestSide: 1200, maxLength: 1_000_000 };

/** The picture drawn anew as a data URL: PNG when it has see-through parts, JPEG otherwise. */
export async function cleanPicture(
  picture: Blob | string,
  limits: PictureLimits = { longestSide: LONGEST_SIDE, maxLength: Infinity }
): Promise<string> {
  let blob: Blob;
  try {
    blob =
      typeof picture === 'string'
        ? new Blob([bytesOfDataUrl(picture)], { type: picture.slice(5, picture.search(/[;,]/)) })
        : picture;
  } catch {
    throw new UnreadablePictureError();
  }
  const readable = await read(blob);
  try {
    // Smaller and smaller until it fits.
    for (let side = limits.longestSide; side >= 16; side = Math.floor(side * 0.8)) {
      const dataUrl = drawn(readable, side);
      if (dataUrl.length <= limits.maxLength) return dataUrl;
    }
    throw new UnreadablePictureError();
  } finally {
    readable.close();
  }
}

function drawn(readable: Readable, longestSide: number): string {
  const scale = scaleWithin(
    readable.width,
    readable.height,
    Math.min(1, longestSide / Math.max(readable.width, readable.height))
  );
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(readable.width * scale));
  canvas.height = Math.max(1, Math.round(readable.height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(readable.source, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  let type = 'image/jpeg';
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] < 255) {
      type = 'image/png';
      break;
    }
  }
  return plainDataUrl(canvas.toDataURL(type, 0.9));
}

/**
 * The marks of a document that was saved before pictures were cleaned. A picture that could not be drawn anew (an
 * unknown kind, too little memory) stays as it is: a mark is never lost. `failed` counts them.
 */
export async function cleanMarkPictures(
  marks: PdfAnnotation[]
): Promise<{ marks: PdfAnnotation[]; failed: number }> {
  let failed = 0;
  const cleaned: PdfAnnotation[] = [];
  for (const mark of marks) {
    if (!mark.imageDataUrl || !needsCleaning(mark.imageDataUrl)) cleaned.push(mark);
    else {
      try {
        cleaned.push({ ...mark, imageDataUrl: await cleanPicture(mark.imageDataUrl) });
      } catch (err) {
        console.warn('Could not clean a picture:', err);
        failed += 1;
        cleaned.push(mark);
      }
    }
  }
  return { marks: cleaned, failed };
}
