/**
 * The text of a page as a person reads it.
 *
 * A PDF does not hold words and lines. It holds pieces of text with a place on the page, in the order the program that made
 * it wrote them. For Arabic a piece is often a single letter, and a line may be written from its left end to its right one.
 * This module puts the pieces back in reading order and finds out where one word ends and the next begins. Search, the
 * marks on the page, selecting and copying all use the same result, so that they agree with each other.
 */

/** What is needed of a text item of PDF.js (`getTextContent({ disableNormalization: true })`). */
export interface PageTextItem {
  str?: string;
  /** [a, b, c, d, x, y] of the start of the piece, on its base line. */
  transform?: number[];
  width?: number;
}

export interface PageText {
  text: string;
  /** For every character of `text`, the item it comes from (-1: a space or line break put between two pieces). */
  itemOf: number[];
  /** For every character of `text`, the part of the item's own string it comes from. */
  fromOf: number[];
  toOf: number[];
  /** The items in reading order, with the spaces between them that the PDF names. */
  order: number[];
}

/**
 * A space is at least this wide, in parts of the letter size. Measured in files of Word, InDesign, Acrobat, Chrome,
 * LibreOffice and MuPDF: letters of one word lie 0 to 0.1 apart, words 0.2 and more.
 */
const WORD_GAP = 0.17;
/** The same where the PDF names a space itself (a line that was squeezed to fit). */
const NAMED_GAP = 0.04;
/** Two pieces on one base line belong together up to this distance; past it they are columns or cells of a table. */
const LINE_GAP = 1.5;
/** How far two base lines may lie apart within a line (small raised or lowered text). */
const LINE_DRIFT = 0.35;

const RTL_LETTER =
  /(?=\p{L})[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const LETTER = /\p{L}/u;
const DIGIT = /\p{Nd}/u;
/** Vowel signs only, also in their forms with a space or kashida below (U+FC5E, U+FE70). */
const ONLY_MARKS = /^[\p{M}\ufc5e-\ufc63\ufe70-\ufe7f]+$/u;
/** Between two parts of one number: 38,500  14/03/2026  4.62  10:30. */
const NUMBER_SEPARATOR = /^[.,:/\-٫٬]$/;
/** Belongs to the number it touches. */
const NUMBER_SIGN = /^[%٪‰$€£¥#°]+$/;

type Kind = 'rtl' | 'ltr' | 'number' | 'other';

interface Piece {
  index: number;
  str: string;
  kind: Kind;
  /** Along the base line. */
  left: number;
  right: number;
  size: number;
}

interface BaseLine {
  /** Its direction, and its distance from the origin. */
  ux: number;
  uy: number;
  base: number;
  /** Size of the letters on it. */
  size: number;
}

interface Line extends BaseLine {
  left: number;
  right: number;
  pieces: Piece[];
  /** The spaces the PDF names itself. */
  spaces: { middle: number; index: number }[];
}

/** The size to measure distances with. A big title does not take in the small lines beside it. */
function commonSize(p: BaseLine, q: BaseLine): number {
  const [small, big] = p.size < q.size ? [p.size, q.size] : [q.size, p.size];
  return big > 2 * small ? small : big;
}

const onOneBaseLine = (p: BaseLine, q: BaseLine): boolean =>
  p.ux * q.ux + p.uy * q.uy > 0.999 && Math.abs(p.base - q.base) <= LINE_DRIFT * commonSize(p, q);

function kindOf(str: string): Kind {
  if (RTL_LETTER.test(str)) return 'rtl';
  if (LETTER.test(str)) return 'ltr';
  return DIGIT.test(str) ? 'number' : 'other';
}

/** The items as pieces on lines. Lines come in the order in which the PDF starts them. */
function collectLines(items: readonly PageTextItem[]): Line[] {
  const lines: Line[] = [];
  let last: Line | null = null;

  items.forEach((item, index) => {
    if (typeof item?.str !== 'string' || !item.str) return;
    const [a, b, c, d, x, y] = item.transform ?? [1, 0, 0, 1, 0, 0];
    const along = Math.hypot(a, b) || 1;
    const size = Math.hypot(c, d) || along;
    const ux = a / along;
    const uy = b / along;
    const left = x * ux + y * uy;
    const right = left + (item.width ?? 0);
    const base = y * ux - x * uy;

    const here = { ux, uy, base, size };
    const fits = (line: Line) => {
      const reach = LINE_GAP * commonSize(line, here);
      return onOneBaseLine(line, here) && left - line.right <= reach && line.left - right <= reach;
    };

    if (!item.str.trim()) {
      // A space has no size of its own. It stays with the line it was written on.
      last?.spaces.push({ middle: (left + right) / 2, index });
      return;
    }

    const piece: Piece = { index, str: item.str, kind: kindOf(item.str), left, right, size };
    const [line, ...others] = lines.filter(fits);
    if (!line) {
      last = { ...here, left, right, pieces: [piece], spaces: [] };
      lines.push(last);
      return;
    }
    last = line;
    // Bold text is often drawn twice, a hair apart: one copy is enough.
    const middle = (left + right) / 2;
    if (
      line.pieces.some((p) => p.str === piece.str && Math.abs((p.left + p.right) / 2 - middle) < 0.1 * size)
    ) {
      return;
    }
    line.pieces.push(piece);
    line.left = Math.min(line.left, left);
    line.right = Math.max(line.right, right);
    // The piece may close the distance between parts of a line that were written apart.
    for (const other of others) {
      line.pieces.push(...other.pieces);
      line.spaces.push(...other.spaces);
      line.left = Math.min(line.left, other.left);
      line.right = Math.max(line.right, other.right);
      lines.splice(lines.indexOf(other), 1);
    }
  });
  return lines;
}

/** The space between two pieces that stand next to each other on the page: none, or the item that names it (-1: no item). */
function spaceBetween(line: Line, left: Piece, right: Piece): number | null {
  const gap = (right.left - left.right) / Math.min(left.size, right.size);
  if (gap <= NAMED_GAP) return null;
  const from = (left.left + left.right) / 2;
  const to = (right.left + right.right) / 2;
  const named = line.spaces.find(({ middle }) => middle > from && middle < to);
  return named ? named.index : gap > WORD_GAP ? -1 : null;
}

/** The pieces of a line in reading order, each with the space that comes before it. */
function readLine(line: Line, pageIsRtl: boolean): { piece: Piece; space: number | null }[] {
  const middleOf = (p: Piece) => p.left + p.right;
  const sorted = [...line.pieces].sort((p, q) => middleOf(p) - middleOf(q));
  // A vowel sign on its own is no neighbour: it lies over its letter and comes right after it.
  const letters = sorted.filter((p) => !ONLY_MARKS.test(p.str));
  const seen = letters.length ? letters : sorted;
  const marksOn = new Map<Piece, Piece[]>();
  if (letters.length) {
    for (const mark of sorted.filter((p) => ONLY_MARKS.test(p.str))) {
      const distance = (p: Piece) => Math.abs(middleOf(p) - middleOf(mark));
      const letter = letters.reduce((best, p) => (distance(p) < distance(best) ? p : best));
      marksOn.set(letter, [...(marksOn.get(letter) ?? []), mark]);
    }
  }
  // Both ends tell which way a line runs. Where they differ («Excel» at the left end, Arabic at the right one) the page does.
  const withLetters = seen.filter((p) => p.kind === 'rtl' || p.kind === 'ltr');
  const lineIsRtl =
    withLetters.length > 0 &&
    (withLetters[0].kind === withLetters[withLetters.length - 1].kind
      ? withLetters[0].kind === 'rtl'
      : pageIsRtl);
  /** gaps[i]: the space between seen[i] and seen[i + 1]. */
  const gaps = seen.slice(1).map((right, i) => spaceBetween(line, seen[i], right));

  /** Parts of an Arabic stretch that are read from left to right: Latin words, and numbers with their signs. */
  const goesOn = (i: number): boolean => {
    const here = seen[i];
    const next = seen[i + 1];
    const touching = gaps[i] === null;
    const latin = (p?: Piece) => p?.kind === 'ltr';
    const forward = (p?: Piece) => p?.kind === 'ltr' || p?.kind === 'number';
    if (!next) return false;
    if (forward(here) && forward(next)) return touching || latin(here) || latin(next);
    if (next.kind === 'other' && forward(here)) {
      if (touching && here.kind === 'number' && NUMBER_SIGN.test(next.str)) return true;
      const after = seen[i + 2];
      if (latin(here) && latin(after)) return true;
      if (!forward(after)) return false;
      return (
        latin(here) || latin(after) || (touching && gaps[i + 1] === null && NUMBER_SEPARATOR.test(next.str))
      );
    }
    if (here.kind === 'other' && forward(next)) {
      if (touching && next.kind === 'number' && NUMBER_SIGN.test(here.str)) return true;
      return i > 0 && forward(seen[i - 1]) && goesOn(i - 1);
    }
    return false;
  };

  const out: { piece: Piece; space: number | null }[] = [];
  /** `gap`: the one between this piece and what was read before it. */
  const read = (i: number, gap: number) => {
    out.push({ piece: seen[i], space: gaps[gap] ?? null });
    for (const mark of marksOn.get(seen[i]) ?? []) out.push({ piece: mark, space: null });
  };
  /** Reads seen[from..to] from right to left. */
  const readBackwards = (from: number, to: number) => {
    for (let end = to; end >= from;) {
      let start = end;
      while (start > from && goesOn(start - 1)) start--;
      for (let i = start; i <= end; i++) read(i, i > start ? i - 1 : end === to ? from - 1 : end);
      end = start - 1;
    }
  };

  if (lineIsRtl) {
    readBackwards(0, seen.length - 1);
    return out;
  }
  for (let i = 0; i < seen.length; i++) {
    if (seen[i].kind !== 'rtl') {
      read(i, i - 1);
      continue;
    }
    // Arabic words inside a Latin line, up to the last one before the next Latin word
    let end = i;
    for (let j = i + 1; j < seen.length && seen[j].kind !== 'ltr'; j++) if (seen[j].kind === 'rtl') end = j;
    readBackwards(i, end);
    i = end;
  }
  return out;
}

/** Letters with the marks that belong to them. */
const CLUSTER = /[^\p{M}]\p{M}*|\p{M}+/gsu;

/** Control characters: some programs write one for a glyph they have no letter for. */
// eslint-disable-next-line no-control-regex
const NOT_TEXT = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f\ufffe\uffff]/g;

/** Puts the text items of a page in reading order. */
export function readPageText(items: readonly PageTextItem[]): PageText {
  const itemOf: number[] = [];
  const fromOf: number[] = [];
  const toOf: number[] = [];
  const order: number[] = [];
  let text = '';
  const add = (chars: string, item: number, from: number, to: number) => {
    text += chars;
    for (let i = 0; i < chars.length; i++) {
      itemOf.push(item);
      fromOf.push(from);
      toOf.push(to);
    }
  };
  const separate = (separator: string) => {
    if (text && !/\s$/.test(text)) add(separator, -1, 0, 0);
  };

  const lines = collectLines(items);
  const letters = { rtl: 0, ltr: 0, number: 0, other: 0 };
  for (const { pieces } of lines) for (const { kind, str } of pieces) letters[kind] += str.length;
  const pageIsRtl = letters.rtl >= letters.ltr;

  let previous: Line | null = null;
  for (const line of lines) {
    if (previous) separate(onOneBaseLine(previous, line) ? ' ' : '\n');
    previous = line;
    for (const { piece, space } of readLine(line, pageIsRtl)) {
      if (space !== null) {
        separate(' ');
        if (space >= 0) order.push(space);
      }
      order.push(piece.index);
      for (const match of piece.str.matchAll(CLUSTER)) {
        const from = match.index;
        const cluster = match[0]
          .normalize('NFKC')
          .replace(/^ (?=\p{M})/u, '')
          .replace(NOT_TEXT, '');
        if (!cluster) continue;
        if (!cluster.trim()) separate(' ');
        else add(cluster, piece.index, from, from + match[0].length);
      }
    }
  }
  return { text, itemOf, fromOf, toOf, order };
}
