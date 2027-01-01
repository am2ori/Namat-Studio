/**
 * Text layout shared by the PDF export: where lines break and which way a block of text runs.
 * Pure functions (the measuring function is passed in), so they can be tested without a canvas.
 */

export type TextDirection = 'rtl' | 'ltr';

// Strong right-to-left letters: Hebrew, Arabic, Syriac, Thaana, N'Ko, and the Arabic presentation forms.
const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
// Strong left-to-right letters: Latin, Greek, Cyrillic, CJK, etc. (anything alphabetic that is not RTL)
const LTR_LETTER = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/;

/**
 * Direction of a block of text the way a browser decides for `dir="auto"`: by its first strong
 * letter. Digits and punctuation are neutral. Text with no letters runs left to right.
 */
export function detectTextDirection(text: string): TextDirection {
  for (const ch of text) {
    if (RTL_LETTER.test(ch)) return 'rtl';
    if (LTR_LETTER.test(ch)) return 'ltr';
  }
  return 'ltr';
}

/**
 * Breaks text into lines that fit maxWidth. Keeps the user's own line breaks (an empty line stays an
 * empty line), breaks between words, and splits a single word that is wider than the line by
 * characters (like `overflow-wrap: break-word` on screen).
 */
export function wrapTextLines(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const out: string[] = [];

  const pushLongWord = (word: string): string => {
    // splits `word` into pieces that fit; returns the last (possibly partial) piece to keep filling
    let piece = '';
    for (const ch of word) {
      if (piece && measure(piece + ch) > maxWidth) {
        out.push(piece);
        piece = ch;
      } else {
        piece += ch;
      }
    }
    return piece;
  };

  for (const paragraph of text.split('\n')) {
    if (!paragraph.trim()) {
      out.push('');
      continue;
    }
    const words = paragraph.split(' ');
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate) <= maxWidth) {
        line = candidate;
      } else if (!line) {
        // the first word of a line does not fit by itself
        line = pushLongWord(word);
      } else {
        out.push(line);
        line = measure(word) <= maxWidth ? word : pushLongWord(word);
      }
    }
    out.push(line);
  }
  return out;
}

/**
 * The characters of a short right-to-left value in the order they stand from left to right: reversed, but a run of
 * digits (also Arabic ones) keeps its order. For boxes that take one character each.
 */
export function visualOrderRtl(text: string): string[] {
  const runs = text.match(/[0-9\u0660-\u0669\u06F0-\u06F9]+|[^]/gu) ?? [];
  return runs.reverse().flatMap((run) => Array.from(run));
}
