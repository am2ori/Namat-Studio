/** Reads what a PDF holds besides its pages, to check where things lead and what came along. */
import * as lib from 'pdf-lib';

const { PDFName, PDFDict, PDFArray, PDFDocument, PDFRef, PDFString, PDFHexString, PDFRawStream } = lib;
const N = (name: string) => PDFName.of(name);

export const load = (bytes: Uint8Array) => PDFDocument.load(bytes, { updateMetadata: false });
type Doc = Awaited<ReturnType<typeof load>>;

const text = (doc: Doc, object: unknown): string => {
  const value = doc.context.lookup(object as never);
  return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : String(value);
};
const dict = (doc: Doc, object: unknown) => doc.context.lookupMaybe(object as never, PDFDict);
const list = (doc: Doc, object: unknown) =>
  doc.context.lookupMaybe(object as never, PDFArray)?.asArray() ?? [];

/** The page a written-out destination leads to, from 1; a name is given as it is. */
function leadsTo(doc: Doc, dest: unknown): number | string | undefined {
  const value = doc.context.lookup(dest as never);
  if (value instanceof PDFArray) return doc.getPages().findIndex((p) => p.ref === value.get(0)) + 1;
  return value === undefined ? undefined : text(doc, value);
}

export function bookmarks(doc: Doc): [string, number | string | undefined][] {
  const out: [string, number | string | undefined][] = [];
  const walk = (first: unknown) => {
    for (let item = dict(doc, first); item; item = dict(doc, item.get(N('Next')))) {
      out.push([text(doc, item.get(N('Title'))), leadsTo(doc, item.get(N('Dest')))]);
      walk(item.get(N('First')));
    }
  };
  walk(dict(doc, doc.catalog.get(N('Outlines')))?.get(N('First')));
  return out;
}

/** Where the links of a page lead: a page number, a name, or nowhere. */
export function links(doc: Doc, page: number): (number | string | undefined)[] {
  return list(doc, doc.getPage(page - 1).node.get(N('Annots')))
    .map((ref) => dict(doc, ref)!)
    .filter((annot) => annot.get(N('Subtype')) === N('Link'))
    .map((annot) => {
      const action = dict(doc, annot.get(N('A')));
      return leadsTo(doc, action ? action.get(N('D')) : annot.get(N('Dest')));
    });
}

/** The layers, and whether each is switched off. */
export function layers(doc: Doc): [string, boolean][] {
  const properties = dict(doc, doc.catalog.get(N('OCProperties')));
  const off = new Set(list(doc, dict(doc, properties?.get(N('D')))?.get(N('OFF'))));
  return list(doc, properties?.get(N('OCGs'))).map((ref) => [
    text(doc, dict(doc, ref)!.get(N('Name'))),
    off.has(ref),
  ]);
}

export function labels(doc: Doc): string[] {
  const nums = list(doc, dict(doc, doc.catalog.get(N('PageLabels')))?.get(N('Nums')));
  return nums.flatMap((start, i) => {
    if (i % 2) return [];
    const label = dict(doc, nums[i + 1])!;
    const part = (key: string) => (label.has(N(key)) ? text(doc, label.get(N(key))) : '');
    return [`${String(start)}:${part('P')}${part('S')}${part('St') && `@${part('St')}`}`];
  });
}

export function attachments(doc: Doc): string[] {
  const names = dict(doc, dict(doc, doc.catalog.get(N('Names')))?.get(N('EmbeddedFiles')));
  return list(doc, names?.get(N('Names'))).flatMap((item, i) => (i % 2 ? [] : [text(doc, item)]));
}

/** The names on the form's own list, and those of the fields it calculates. */
export function form(doc: Doc): { fields: string[]; order: string[]; scripts: string } {
  const own = dict(doc, doc.catalog.get(N('AcroForm')));
  const name = (ref: unknown) => text(doc, dict(doc, ref)!.get(N('T')));
  const scripts = list(doc, own?.get(N('Fields'))).map((ref) => {
    const calculate = dict(doc, dict(doc, dict(doc, ref)!.get(N('AA')))?.get(N('C')));
    return calculate ? text(doc, calculate.get(N('JS'))) : '';
  });
  return {
    fields: list(doc, own?.get(N('Fields'))).map(name),
    order: list(doc, own?.get(N('CO'))).map(name),
    scripts: scripts.join('\n'),
  };
}

/** Everything written anywhere in the file: dictionaries, strings and what the streams hold. */
export function everything(doc: Doc): string {
  return doc.context
    .enumerateIndirectObjects()
    .map(([, object]) => {
      if (!(object instanceof PDFRawStream)) return String(object);
      return `${String(object.dict)}\n${new TextDecoder('latin1').decode(lib.decodePDFRawStream(object).decode())}`;
    })
    .join('\n');
}
export { PDFRef };
