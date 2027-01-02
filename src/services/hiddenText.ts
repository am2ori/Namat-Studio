/**
 * The words of the marks under their picture, as text that is not painted (render mode 3): so that they can be
 * searched, copied and read aloud by programs. The font has no shapes, only the Unicode value of each code, as the
 * programs that read scans into text write it. Part of the writer.
 */
import type { PDFDocument, PDFPage, PDFRef } from 'pdf-lib';
import { HIDDEN_FONT, visualToPdfPoint } from './editablePdf';
import { visualOrder } from './visualOrder';

export interface WordRun {
  text: string;
  /** Left end and baseline on the page as shown, in points from its top left. */
  x: number;
  y: number;
  size: number;
  /** As wide as the line is painted: what a selection covers. */
  width: number;
  rtl: boolean;
  /** Turned on the page as shown, clockwise. */
  turn?: number;
}

/** Bytes of one glyph below. */
const GLYPH = 24;

/**
 * A TrueType font of so many glyphs, each code its own. Each outline is a line there and back: it has a size and no
 * area, so it paints nothing even where it were painted. (MuPDF gives no invisible text back for glyphs without an
 * outline, or for many codes mapped onto one glyph.)
 */
function emptyFont(glyphs: number): Uint8Array {
  const table = (size: number, write: (view: DataView) => void) => {
    const bytes = new Uint8Array(size);
    write(new DataView(bytes.buffer));
    return bytes;
  };
  const tables: [string, Uint8Array][] = [
    [
      'glyf',
      table(glyphs * GLYPH, (v) => {
        for (let g = 0; g < glyphs; g++) {
          const at = g * GLYPH;
          v.setInt16(at, 1); // one contour
          v.setInt16(at + 6, 500); // its box
          v.setInt16(at + 8, 700);
          v.setUint16(at + 10, 1); // of two points, on the curve, told as 16-bit steps
          v.setUint8(at + 14, 1);
          v.setUint8(at + 15, 1);
          v.setInt16(at + 18, 500);
          v.setInt16(at + 22, 700);
        }
      }),
    ],
    [
      'head',
      table(54, (v) => {
        v.setUint32(0, 0x00010000);
        v.setUint32(4, 0x00010000);
        v.setUint32(12, 0x5f0f3cf5);
        v.setUint16(16, 3);
        v.setUint16(18, 1000); // units per em
        v.setInt16(38, -200);
        v.setInt16(40, 500);
        v.setInt16(42, 800);
        v.setUint16(46, 8);
        v.setInt16(48, 2);
      }),
    ],
    [
      'hhea',
      table(36, (v) => {
        v.setUint32(0, 0x00010000);
        v.setInt16(4, 800);
        v.setInt16(6, -200);
        v.setUint16(10, 500);
        v.setInt16(18, 1);
        v.setUint16(34, 1); // one advance for all
      }),
    ],
    // The one advance, then a side bearing for each further glyph.
    ['hmtx', table(4 + (glyphs - 1) * 2, (v) => v.setUint16(0, 500))],
    [
      'loca',
      table((glyphs + 1) * 2, (v) => {
        for (let g = 0; g <= glyphs; g++) v.setUint16(g * 2, (g * GLYPH) / 2);
      }),
    ],
    [
      'maxp',
      table(32, (v) => {
        v.setUint32(0, 0x00010000);
        v.setUint16(4, glyphs);
        v.setUint16(6, 2); // points
        v.setUint16(8, 1); // contours
        v.setUint16(14, 2);
      }),
    ],
  ];
  const padded = (n: number) => (n + 3) & ~3;
  const head = 12 + tables.length * 16;
  const font = new Uint8Array(head + tables.reduce((sum, [, t]) => sum + padded(t.length), 0));
  const view = new DataView(font.buffer);
  view.setUint32(0, 0x00010000);
  view.setUint16(4, tables.length);
  view.setUint16(6, 64);
  view.setUint16(8, 2);
  view.setUint16(10, tables.length * 16 - 64);
  let at = head;
  tables.forEach(([tag, data], i) => {
    const record = 12 + i * 16;
    for (let c = 0; c < 4; c++) font[record + c] = tag.charCodeAt(c);
    view.setUint32(record + 8, at);
    view.setUint32(record + 12, data.length);
    font.set(data, at);
    const words = new DataView(font.buffer, at, padded(data.length));
    let sum = 0;
    for (let w = 0; w < words.byteLength; w += 4) sum = (sum + words.getUint32(w)) >>> 0;
    view.setUint32(record + 4, sum);
    at += padded(data.length);
  });
  return font;
}

const hex = (n: number) => n.toString(16).padStart(4, '0');

const unicodeMap = (codes: Map<string, number>) => {
  const entries = [...codes].map(([char, code]) => {
    const utf16 = Array.from({ length: char.length }, (_, i) => hex(char.charCodeAt(i))).join('');
    return `<${hex(code)}> <${utf16}>`;
  });
  const blocks: string[] = [];
  for (let i = 0; i < entries.length; i += 100) {
    const block = entries.slice(i, i + 100);
    blocks.push(`${block.length} beginbfchar\n${block.join('\n')}\nendbfchar`);
  }
  return [
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def /CMapType 2 def',
    '1 begincodespacerange <0000> <FFFF> endcodespacerange',
    ...blocks,
    'endcmap CMapName currentdict /CMap defineresource pop end end',
  ].join('\n');
};

/** One font for the whole document, made when the last page has its words. */
export async function hiddenTextWriter(doc: PDFDocument) {
  const lib = await import('pdf-lib');
  const { PDFName, PDFNumber, PDFOperator, PDFHexString, PDFString } = lib;
  const { context } = doc;
  const codes = new Map<string, number>();
  let font: PDFRef | undefined;

  return {
    /** Writes the runs of one page, after what is already drawn on it. */
    write(
      page: PDFPage,
      runs: WordRun[],
      box: { x: number; y: number; width: number; height: number },
      angle: number
    ): void {
      font ??= context.nextRef();
      const key = page.node.newFontDictionary(HIDDEN_FONT, font);
      const [shownWidth, shownHeight] = angle % 180 ? [box.height, box.width] : [box.width, box.height];
      const number = (n: number) => PDFNumber.of(Math.round(n * 1000) / 1000);
      const op = (name: string, args: unknown[] = []) => PDFOperator.of(name as never, args as never);
      page.pushOperators(lib.pushGraphicsState());
      for (const run of runs) {
        const shown = visualOrder(run.text, run.rtl);
        if (shown.length === 0 || run.width <= 0) continue;
        const coded = shown.map((char) => {
          let code = codes.get(char);
          if (code === undefined) codes.set(char, (code = codes.size + 1));
          return hex(code);
        });
        const [x, y] = visualToPdfPoint(
          run.x / shownWidth,
          run.y / shownHeight,
          box.width,
          box.height,
          angle
        );
        // The line runs as the page does, less what its own box turned it.
        const turn = ((angle - (run.turn ?? 0)) * Math.PI) / 180;
        const [cos, sin] = [Math.round(Math.cos(turn)), Math.round(Math.sin(turn))];
        page.pushOperators(
          op('BT'),
          op('Tf', [key, number(run.size)]),
          op('Tr', [number(3)]),
          op('Tz', [number((run.width / (shown.length * 0.5 * run.size)) * 100)]),
          op('Tm', [cos, sin, -sin, cos, box.x + x, box.y + y].map(number)),
          op('Tj', [PDFHexString.of(coded.join(''))]),
          op('ET')
        );
      }
      page.pushOperators(lib.popGraphicsState());
    },

    /** The font of all that was written. */
    finish(): void {
      if (!font) return;
      const program = emptyFont(codes.size + 1);
      const descriptor = context.register(
        context.obj({
          Type: 'FontDescriptor',
          FontName: HIDDEN_FONT,
          Flags: 4,
          FontBBox: [0, -200, 500, 800],
          ItalicAngle: 0,
          Ascent: 800,
          Descent: -200,
          CapHeight: 700,
          StemV: 80,
          FontFile2: context.register(context.flateStream(program, { Length1: program.length })),
        })
      );
      const descendant = context.register(
        context.obj({
          Type: 'Font',
          Subtype: 'CIDFontType2',
          BaseFont: HIDDEN_FONT,
          CIDSystemInfo: {
            Registry: PDFString.of('Adobe'),
            Ordering: PDFString.of('Identity'),
            Supplement: 0,
          },
          FontDescriptor: descriptor,
          DW: 500,
          CIDToGIDMap: 'Identity',
        })
      );
      context.assign(
        font,
        context.obj({
          Type: 'Font',
          Subtype: 'Type0',
          BaseFont: HIDDEN_FONT,
          Encoding: PDFName.of('Identity-H'),
          DescendantFonts: [descendant],
          ToUnicode: context.register(context.flateStream(unicodeMap(codes))),
        })
      );
    },
  };
}
