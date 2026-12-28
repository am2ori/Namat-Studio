/**
 * Arabic PDF files the way real programs write them, built from plain text so that the right answer is known.
 *  - `lines`: a whole line in one piece, from its left end to its right one; lam-alef is one glyph (Word, InDesign).
 *  - `letters-from-left`: every letter on its own, from the left end of the line, with the letter shapes and the Persian
 *    letters that Arial names them with (Chrome and what prints with it).
 *  - `letters-from-right`: every letter on its own, in the order they are read; no spaces, only distances (MuPDF, Word).
 */
export type Store = 'lines' | 'letters-from-left' | 'letters-from-right';
export const STORES: Store[] = ['lines', 'letters-from-left', 'letters-from-right'];

export const PAGE = { width: 500, height: 300 };
const SIZE = 16;
const RIGHT = 460;
const LETTER_WIDTH = 0.5;
const SPACE_WIDTH = 0.25;

/** Letters that Chrome writes with another code than the plain letter (shape for the start of a word). */
const SHAPES: Record<string, string> = { ي: '\ufbfe', ك: '\ufb90', ه: '\ufbac', ب: '\ufe91', س: '\ufeb3' };

interface Glyph {
  /** What the glyph stands for, and where it begins in the line. */
  letters: string;
  at: number;
  left: number;
  width: number;
}

const baseLine = (line: number) => PAGE.height - 60 - line * 40;

/** The glyphs of a line in the order they are read, each with its place on the page. */
function layOut(line: string): Glyph[] {
  const glyphs = [...line.matchAll(/ل[اأإآ]|./gsu)].map((m) => ({
    letters: m[0],
    at: m.index,
    left: 0,
    width: (m[0] === ' ' ? SPACE_WIDTH : LETTER_WIDTH) * SIZE,
  }));
  const ltr = /[A-Za-z0-9]+([.,:/-][A-Za-z0-9]+)*/g;
  const stretch = (at: number) =>
    [...line.matchAll(ltr)].find((m) => at >= m.index && at < m.index + m[0].length);
  let x = RIGHT;
  for (let i = 0; i < glyphs.length;) {
    // a number or a Latin word runs from left to right inside the line
    const run = stretch(glyphs[i].at);
    const end = run ? run.index + run[0].length : 0;
    const part = run ? glyphs.filter((g) => g.at >= run.index && g.at < end) : [glyphs[i]];
    x -= part.reduce((sum, g) => sum + g.width, 0);
    let left = x;
    for (const glyph of part) {
      glyph.left = left;
      left += glyph.width;
    }
    i += part.length;
  }
  return glyphs;
}

/** Where a word of a line is drawn, in points from the left and the top of the page. */
export function placeOf(line: string, lineNumber: number, word: string) {
  const from = line.indexOf(word);
  const glyphs = layOut(line).filter((g) => g.at >= from && g.at < from + word.length);
  return {
    left: Math.min(...glyphs.map((g) => g.left)),
    right: Math.max(...glyphs.map((g) => g.left + g.width)),
    baseLine: PAGE.height - baseLine(lineNumber),
    size: SIZE,
  };
}

const hex = (n: number, digits: number) => n.toString(16).padStart(digits, '0');

export function arabicPdf(pages: string[][], store: Store): Buffer {
  const codes = new Map<string, number>([[' ', 32]]);
  const codeOf = (letters: string) => {
    if (!codes.has(letters)) codes.set(letters, 32 + codes.size);
    return hex(codes.get(letters)!, 2);
  };

  const contents = pages.map((lines) =>
    lines
      .map((line, n) => {
        const y = baseLine(n);
        const glyphs = layOut(line);
        const fromLeft = [...glyphs].sort((a, b) => a.left - b.left);
        if (store === 'lines') {
          const text = fromLeft.map((g) => codeOf(g.letters)).join('');
          return `BT /F0 ${SIZE} Tf ${fromLeft[0].left} ${y} Td <${text}> Tj ET`;
        }
        // two names for one font keep PDF.js from putting the letters together again
        return (store === 'letters-from-left' ? fromLeft : glyphs)
          .filter((g) => store === 'letters-from-left' || g.letters !== ' ')
          .map((g, i) => `BT /F${i % 2} ${SIZE} Tf ${g.left} ${y} Td <${codeOf(g.letters)}> Tj ET`)
          .join('\n');
      })
      .join('\n')
  );

  const unicode = (letters: string) => {
    const named = store === 'letters-from-left' ? (SHAPES[letters] ?? letters) : letters;
    return [...named].map((c) => hex(c.charCodeAt(0), 4)).join('');
  };
  const map = [...codes].map(([letters, code]) => `<${hex(code, 2)}> <${unicode(letters)}>`).join('\n');
  const toUnicode = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapType 2 def
1 begincodespacerange <00> <ff> endcodespacerange
${codes.size} beginbfchar
${map}
endbfchar endcmap end end`;
  const widths = Array.from({ length: 224 }, (_, i) => (i === 0 ? SPACE_WIDTH : LETTER_WIDTH) * 1000).join(
    ' '
  );

  const stream = (data: string) => `<< /Length ${data.length} >>\nstream\n${data}\nendstream`;
  const pageId = (i: number) => 5 + 2 * i;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] >>`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /FirstChar 32 /LastChar 255 /Widths [${widths}] /ToUnicode 4 0 R >>`,
    stream(toUnicode),
    ...contents.flatMap((content, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Contents ${pageId(i) + 1} 0 R ` +
        '/Resources << /Font << /F0 3 0 R /F1 3 0 R >> >> >>',
      stream(content),
    ]),
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}
