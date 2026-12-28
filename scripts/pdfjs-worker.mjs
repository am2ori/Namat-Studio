// PDF.js turns a piece of Arabic around, because PDF files hold it from left to right. A glyph that stands for several
// letters (lam-alef in every Arabic font: لا لأ لإ لآ) already names them in the order they are read, and is turned around with
// the rest: «الإيجار» becomes «اإليجار». Nothing in the result tells the two cases apart afterwards, so the letters of such a glyph
// are put in the order of the page here, before the turn. PDF.js 4.10 and 6.5 both have this fault.

const PUSH_GLYPH = /(saveLastChar\((\w+)\)\s*&&\s*(\w+)\.str\.push\(" "\);\s*\3\.str\.push\()\2(\))/g;

const NOTICE =
  '/* Modified by Namat Studio: letters of one Arabic glyph keep their order (scripts/pdfjs-worker.mjs). */\n';

/** The source of the PDF.js worker (`build/pdf.worker.min.mjs`) with the correction. Stops when PDF.js changed there. */
export function correctWorker(source) {
  const places = source.match(PUSH_GLYPH)?.length ?? 0;
  if (places !== 1) {
    throw new Error(
      `pdfjs-worker: expected one place where PDF.js adds a glyph to the text, found ${places}. ` +
        'PDF.js changed: look at buildTextContentItem in its worker and adapt scripts/pdfjs-worker.mjs.'
    );
  }
  const turned = (glyph) =>
    `${glyph}.length>1&&/^[\\u0590-\\u08ff\\ufb1d-\\ufefc]+$/.test(${glyph})?[...${glyph}].reverse().join(""):${glyph}`;
  return NOTICE + source.replace(PUSH_GLYPH, (_, start, glyph, _chunk, end) => start + turned(glyph) + end);
}
