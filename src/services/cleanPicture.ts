/**
 * Every picture that becomes a mark or a signature passes through here. A photo carries what the camera wrote into it
 * (where and when it was taken, with what), and a saved PDF holds the picture itself, so whoever gets the PDF could
 * read all of it. The picture is drawn anew: turned as it is meant to be seen, without anything but its pixels, and not
 * larger than a page needs.
 */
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

const word = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];

/** A JPEG that holds only its picture (JFIF, a colour profile, Adobe's colour note) and is small enough. */
function isPlainJpeg(b: Uint8Array): boolean {
  if (b[0] !== 0xff || b[1] !== 0xd8) return false;
  for (let at = 2; at + 4 <= b.length; at += 2 + word(b, at + 2)) {
    if (b[at] !== 0xff) return false;
    const marker = b[at + 1];
    if (marker === 0xda) return true; // the picture itself begins
    // Comments, and every application block but JFIF (E0), the colour profile (E2) and Adobe's colour note (EE).
    if (marker === 0xfe || (marker >= 0xe1 && marker <= 0xef && marker !== 0xe2 && marker !== 0xee))
      return false;
    const isSize = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSize && Math.max(word(b, at + 5), word(b, at + 7)) > LONGEST_SIDE) return false;
  }
  return false;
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

/** A PNG that holds only its picture and is small enough. */
function isPlainPng(b: Uint8Array): boolean {
  if (b[0] !== 0x89 || b[1] !== 0x50) return false;
  for (let at = 8; at + 8 <= b.length;) {
    const length = b[at] * 0x1000000 + (b[at + 1] << 16) + word(b, at + 2);
    const type = String.fromCharCode(...b.subarray(at + 4, at + 8));
    if (!PICTURE_CHUNKS.has(type)) return false;
    if (type === 'IHDR' && Math.max(word(b, at + 10), word(b, at + 14)) > LONGEST_SIDE) return false;
    if (type === 'IEND') return true;
    at += 12 + length;
  }
  return false;
}

/** False when nothing would be gained by drawing it anew. Anything that is not understood is drawn anew. */
export function needsCleaning(dataUrl: string): boolean {
  if (!/^data:image\/(jpeg|png);base64,/.test(dataUrl)) return true;
  try {
    const bytes = bytesOfDataUrl(dataUrl);
    return !(isPlainJpeg(bytes) || isPlainPng(bytes));
  } catch {
    return true;
  }
}

/** The picture drawn anew as a data URL: PNG when it has see-through parts, JPEG otherwise. */
export async function cleanPicture(picture: Blob | string): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    const blob =
      typeof picture === 'string'
        ? new Blob([bytesOfDataUrl(picture)], { type: picture.slice(5, picture.indexOf(';')) })
        : picture;
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    throw new UnreadablePictureError();
  }
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 255) return canvas.toDataURL('image/png');
  return canvas.toDataURL('image/jpeg', 0.9);
}

/**
 * The marks of a document that was saved before pictures were cleaned. `unreadable` counts pictures that could not be
 * drawn anew: they cannot be shown either, and are left out rather than passed on with what they carry.
 */
export async function cleanMarkPictures(
  marks: PdfAnnotation[]
): Promise<{ marks: PdfAnnotation[]; unreadable: number }> {
  let unreadable = 0;
  const cleaned: PdfAnnotation[] = [];
  for (const mark of marks) {
    if (!mark.imageDataUrl || !needsCleaning(mark.imageDataUrl)) cleaned.push(mark);
    else {
      try {
        cleaned.push({ ...mark, imageDataUrl: await cleanPicture(mark.imageDataUrl) });
      } catch {
        unreadable += 1;
      }
    }
  }
  return { marks: cleaned, unreadable };
}
