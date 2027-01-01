/**
 * What a document says about itself: title, author, subject, keywords. They belong to whoever made it: they are read
 * from the file, and a save changes only what the person changed. A file may say them twice, in its information and in
 * its XMP packet; both are kept the same.
 */
import type { PDFDocument } from 'pdf-lib';
import type { PdfDocumentMetadata } from '../types/pdf';

const KEYS = {
  title: ['Title', 'dc:title'],
  author: ['Author', 'dc:creator'],
  subject: ['Subject', 'dc:description'],
  keywords: ['Keywords', 'pdf:Keywords'],
} as const;
type Key = keyof typeof KEYS;
const ALL = Object.keys(KEYS) as Key[];

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
    hex || dec ? String.fromCodePoint(parseInt(hex ?? dec, hex ? 16 : 10)) : (ENTITIES[name] ?? all)
  );
const escapeXml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] ?? '&quot;');

const element = (name: string) => new RegExp(`(<${name}(?:\\s[^>]*[^/>]|\\s)?>)([\\s\\S]*?)(</${name}>)`);
const attribute = (name: string) => new RegExp(`(\\s${name}=)("[^"]*"|'[^']*')`);

function inXmp(xmp: string, key: Key): string {
  const name = KEYS[key][1];
  const found = element(name).exec(xmp);
  if (!found) return unescapeXml(attribute(name).exec(xmp)?.[2].slice(1, -1) ?? '').trim();
  const items = [...found[2].matchAll(/<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/g)].map((m) => m[1]);
  // A title in several languages: the first is the default one. Several authors are all meant.
  const text = items.length === 0 ? found[2] : key === 'author' ? items.join(', ') : items[0];
  return unescapeXml(text.replace(/<[^>]*>/g, '')).trim();
}

function setInXmp(xmp: string, key: Key, value: string): string {
  const name = KEYS[key][1];
  const text = escapeXml(value);
  const list = key === 'author' ? 'Seq' : 'Alt';
  const item = key === 'author' ? '<rdf:li>' : '<rdf:li xml:lang="x-default">';
  const body = key === 'keywords' ? text : `<rdf:${list}>${item}${text}</rdf:li></rdf:${list}>`;
  return xmp
    .replace(element(name), (_, open: string, _old, close: string) => (value ? `${open}${body}${close}` : ''))
    .replace(attribute(name), (_, start: string) => `${start}"${text}"`);
}

/** What the file says, from its information and, where that is silent, from its XMP packet. */
export function detailsOf(info: Record<string, unknown>, xmp = ''): PdfDocumentMetadata {
  const details = { title: '', author: '', subject: '', keywords: '' };
  for (const key of ALL) {
    const held = info[KEYS[key][0]];
    details[key] = (typeof held === 'string' && held.replace(/\0/g, '').trim()) || inXmp(xmp, key);
  }
  return details;
}

/** What versions up to 2.2.6 wrote over every document's own details. The author by its FNV-1a sum: no name is needed. */
const OLD_AUTHOR = 0x70a6dcf0;
const sumOf = (text: string) => {
  let sum = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) sum = Math.imul(sum ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return sum;
};
const OLD_SUBJECT = 'PDF Document';
const OLD_KEYWORDS = /^PDF,? Namat Studio,? ستوديو نمط$/;

/** Without what older versions put there by themselves: `own` stands in its place. */
export function withoutOldDefaults(
  details: PdfDocumentMetadata,
  own: PdfDocumentMetadata = { title: details.title, author: '', subject: '', keywords: '' },
  fileName?: string
): PdfDocumentMetadata {
  if (!OLD_KEYWORDS.test(details.keywords)) return details;
  return {
    title: details.title === fileName ? own.title : details.title,
    author: sumOf(details.author) === OLD_AUTHOR ? own.author : details.author,
    subject: details.subject === OLD_SUBJECT ? own.subject : details.subject,
    keywords: own.keywords,
  };
}

/** The details a document open for writing has, and its XMP packet where it can be written again. */
async function held(doc: PDFDocument) {
  const { PDFDict, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFString, decodePDFRawStream } =
    await import('pdf-lib');
  const { context, catalog } = doc;
  const found = context.lookup(context.trailerInfo.Info);
  const info = found instanceof PDFDict ? found : context.obj({});
  if (info !== found) context.trailerInfo.Info = context.register(info);
  const values: Record<string, unknown> = {};
  for (const key of ALL) {
    const value = info.lookup(PDFName.of(KEYS[key][0]));
    if (value instanceof PDFString || value instanceof PDFHexString)
      values[KEYS[key][0]] = value.decodeText();
  }
  const ref = catalog.get(PDFName.of('Metadata'));
  const stream = catalog.lookup(PDFName.of('Metadata'));
  let xmp = '';
  if (ref instanceof PDFRef && stream instanceof PDFRawStream) {
    try {
      xmp = new TextDecoder('utf-8', { fatal: true }).decode(decodePDFRawStream(stream).decode());
    } catch {
      // Packed or written in a way that is not read here: it stays as it is.
    }
  }
  return { info, ref, xmp, details: detailsOf(values, xmp) };
}

export const readDetails = async (doc: PDFDocument): Promise<PdfDocumentMetadata> =>
  (await held(doc)).details;

/** Writes what differs from what the document says already, and nothing else. */
export async function writeDetails(doc: PDFDocument, details: PdfDocumentMetadata): Promise<void> {
  const { PDFHexString, PDFName, PDFRef, PDFString } = await import('pdf-lib');
  const { info, ref, xmp, details: own } = await held(doc);
  let packet = xmp;
  for (const key of ALL) {
    const value = details[key].trim();
    if (value === own[key]) continue;
    const name = PDFName.of(KEYS[key][0]);
    if (value) info.set(name, PDFHexString.fromText(value));
    else info.delete(name);
    packet = setInXmp(packet, key, value);
  }
  if (packet !== xmp && ref instanceof PDFRef) {
    doc.context.assign(
      ref,
      doc.context.stream(new TextEncoder().encode(packet), { Type: 'Metadata', Subtype: 'XML' })
    );
  }
  doc.setProducer('Namat Studio');
  // The program the document was made with stays named; the library names itself where there is none.
  const creator = info.lookup(PDFName.of('Creator'));
  const madeWith =
    creator instanceof PDFString || creator instanceof PDFHexString ? creator.decodeText().trim() : '';
  if (!madeWith || madeWith.startsWith('pdf-lib')) doc.setCreator('Namat Studio');
}
