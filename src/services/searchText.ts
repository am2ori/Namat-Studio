/** How search compares what a person types with the text of a page. */

/** The letters and signs people type in place of others, or leave out. */
const SAME_LETTER: Record<string, string> = {
  أ: 'ا',
  إ: 'ا',
  آ: 'ا',
  ٱ: 'ا',
  ة: 'ه',
  ى: 'ي',
  // Persian and Urdu letters that look the same. Many fonts name their Arabic glyphs with these.
  ی: 'ي',
  ک: 'ك',
  ھ: 'ه',
  ہ: 'ه',
  ە: 'ه',
};

/**
 * Text as search compares it: Arabic presentation forms as plain letters, no vowel signs, kashida or invisible signs, one
 * form for letters that are written in several ways, and Arabic digits as 0-9.
 */
export function normalizeArabicText(input: string): string {
  if (!input) return '';
  return input
    .normalize('NFKC')
    .replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640\p{Cf}]/gu, '')
    .replace(/[أإآٱةى\u06cc\u06a9\u06be\u06c1\u06d5]/g, (letter) => SAME_LETTER[letter])
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 0xf));
}

/** One character of a page rarely differs from the others: remember what each becomes. */
const folded = new Map<string, string>();

function fold(char: string): string {
  let out = folded.get(char);
  if (out === undefined) {
    out = /\s/.test(char) ? ' ' : normalizeArabicText(char).toLowerCase();
    folded.set(char, out);
  }
  return out;
}

/** `text` as search compares it, and for each of its characters the place in `text` it comes from. */
function foldText(text: string): { plain: string; places: number[] } {
  let plain = '';
  const places: number[] = [];
  let at = 0;
  for (const char of text) {
    const out = fold(char);
    // Any space, line break or several of them count as one space, so that words are found across two lines.
    if (out && !(out === ' ' && (plain === '' || plain.endsWith(' ')))) {
      plain += out;
      for (let i = 0; i < out.length; i++) places.push(at);
    }
    at += char.length;
  }
  return { plain, places };
}

/**
 * Every place in `text` where `query` stands, however its Arabic letters are written. When there is none, it is tried
 * backwards: some old programs store Arabic the way it looks from left to right.
 */
export function findInText(query: string, text: string): { start: number; end: number }[] {
  const wanted = foldText(query).plain.trim();
  if (!wanted) return [];
  const { plain, places } = foldText(text);
  const find = (needle: string) => {
    const found: { start: number; end: number }[] = [];
    for (let at = plain.indexOf(needle); at !== -1; at = plain.indexOf(needle, at + needle.length)) {
      const start = places[at];
      found.push({ start, end: Math.max(start + 1, places[at + needle.length] ?? text.length) });
    }
    return found;
  };
  const found = find(wanted);
  const backwards = [...wanted].reverse().join('');
  return found.length || wanted.length < 2 || backwards === wanted ? found : find(backwards);
}
