import type { Box, TextOnPage } from './searchMarks';
import { partOfLength } from './searchMarks';

/** A place between two letters, as the document knows it. */
export interface Place {
  node: Node;
  offset: number;
}

interface Word extends Box {
  index: number;
}

/** A line of the page, its pieces in reading order. */
interface Line extends Box {
  words: Word[];
  /** Read from the right end to the left one. */
  rtl: boolean;
}

const RTL_LETTER = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const DIGIT_OR_LATIN = /[0-9A-Za-z\u0660-\u0669\u06f0-\u06f9]/;
const MARK = /\p{M}/u;

const linesOfText = new WeakMap<TextOnPage, Line[]>();
const middle = (box: Box) => (box.left + box.right) / 2;

function linesOf(text: TextOnPage): Line[] {
  const known = linesOfText.get(text);
  if (known) return known;
  const { page, items, elements } = text;
  const lines: Line[] = [];
  let words: Word[] = [];
  const endLine = () => {
    if (!words.length) return;
    const [first, last] = [words[0], words[words.length - 1]];
    lines.push({
      words,
      rtl: words.length > 1 ? middle(first) > middle(last) : elements[first.index].dir === 'rtl',
      left: Math.min(...words.map((w) => w.left)),
      right: Math.max(...words.map((w) => w.right)),
      top: Math.min(...words.map((w) => w.top)),
      bottom: Math.max(...words.map((w) => w.bottom)),
    });
    words = [];
  };
  for (let i = 0; i < page.text.length; i++) {
    const index = page.itemOf[i];
    if (page.text[i] === '\n') endLine();
    if (index < 0 || words[words.length - 1]?.index === index) continue;
    // Lines that run upwards or downwards are left to the browser.
    const [a, b] = items[index].transform ?? [1, 0];
    if (Math.abs(b) > Math.abs(a) || !elements[index].firstChild) continue;
    words.push({ index, ...text.boxOf(index) });
  }
  endLine();
  linesOfText.set(text, lines);
  return lines;
}

/** The place in a piece of text that is nearest to `x`. */
function placeInWord(text: TextOnPage, word: Word, x: number): Place {
  const element = text.elements[word.index];
  const node = element.firstChild!;
  const letters = node.textContent ?? '';
  const [a, b] = text.items[word.index].transform ?? [1, 0];
  const angle = (Math.atan2(-b, a) * 180) / Math.PI + text.rotation;
  const at = (x - word.left) / (word.right - word.left || 1);
  let best = { distance: Infinity, offset: 0 };
  for (let i = 0; i < letters.length; i++) {
    const [from, to] = letters.length === 1 ? [0, 1] : partOfLength(element, i, i + 1, angle);
    const rtl = RTL_LETTER.test(letters[i]) || (element.dir === 'rtl' && !DIGIT_OR_LATIN.test(letters[i]));
    let after = i + 1;
    while (after < letters.length && MARK.test(letters[after])) after++;
    for (const [edge, offset] of rtl
      ? [
          [to, i],
          [from, after],
        ]
      : [
          [from, i],
          [to, after],
        ]) {
      const distance = Math.abs(at - edge);
      if (distance < best.distance) best = { distance, offset };
    }
  }
  return { node, offset: best.offset };
}

/**
 * The place in the text for a point of the screen, from the measures of the PDF. Browsers go by the word that is exactly
 * under the pointer: a quick movement then loses the first and last letters of a line, above all where every letter is a piece
 * of its own. `null` where no line is near.
 */
export function placeAt(
  text: TextOnPage,
  layer: HTMLElement,
  clientX: number,
  clientY: number
): Place | null {
  const sheet = layer.getBoundingClientRect();
  if (!sheet.width || !sheet.height) return null;
  const sx = (clientX - sheet.left) / sheet.width;
  const sy = (clientY - sheet.top) / sheet.height;
  // back to the page before it was turned
  const [x, y] =
    text.rotation === 90
      ? [sy, 1 - sx]
      : text.rotation === 180
        ? [1 - sx, 1 - sy]
        : text.rotation === 270
          ? [1 - sy, sx]
          : [sx, sy];

  let line: Line | null = null;
  let least = Infinity;
  for (const one of linesOf(text)) {
    const away = Math.abs(y - (one.top + one.bottom) / 2) / (one.bottom - one.top);
    const beside = Math.max(0, one.left - x, x - one.right);
    // Of two columns the nearer one. A short line still counts when the pointer is past its end.
    if (away <= 1 && away + 1.5 * beside < least) {
      line = one;
      least = away + 1.5 * beside;
    }
  }
  if (!line) return null;

  const under = line.words
    .filter((w) => x >= w.left && x <= w.right)
    .sort((p, q) => Math.abs(middle(p) - x) - Math.abs(middle(q) - x))[0];
  if (under) return placeInWord(text, under, x);
  // Between two words or past an end: after the last word that was passed.
  const passed = line.words.filter((w) => (line.rtl ? middle(w) > x : middle(w) < x));
  const word = passed[passed.length - 1] ?? line.words[0];
  const node = text.elements[word.index].firstChild!;
  return { node, offset: passed.length ? (node.textContent?.length ?? 0) : 0 };
}
