/**
 * A line of text in the order its characters stand on the page from left to right: how text lies in a PDF, and what its
 * readers turn back into the order it is read in. The rules of the Unicode bidirectional algorithm that one line of
 * Arabic, Latin, digits and punctuation needs; no explicit embeddings. Brackets stay the characters that were typed:
 * nothing is painted, and readers do not turn a mirrored one back.
 */
const RIGHT =
  /[\u0590-\u05FF\u0608\u060B\u060D\u061B-\u064A\u066D-\u06EF\u06FA-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const DIGIT = /[0-9\u0660-\u0669\u06F0-\u06F9]/;
const MARK = /\p{M}/u;
const LETTER = /\p{L}/u;
type Kind = 'R' | 'L' | 'N' | '?';

export function visualOrder(line: string, rtl: boolean): string[] {
  const chars = Array.from(line);
  const kinds: Kind[] = [];
  chars.forEach((c, i) => {
    if (MARK.test(c)) kinds.push(kinds[i - 1] ?? '?');
    else if (DIGIT.test(c)) kinds.push('N');
    else if (RIGHT.test(c)) kinds.push('R');
    else if (LETTER.test(c)) kinds.push('L');
    else kinds.push('?');
  });
  // A point or a colon inside a number is part of it.
  chars.forEach((c, i) => {
    if (/[.,:/\u066B\u066C]/.test(c) && kinds[i - 1] === 'N' && kinds[i + 1] === 'N') kinds[i] = 'N';
  });

  // Each character's level: odd runs right to left. Neutrals take the side both neighbours are on, else the line's.
  const base = rtl ? 1 : 0;
  // A number counts as right to left beside neutrals only where Arabic comes before it: after Latin it is part of it.
  const numberSide = (i: number): 'R' | 'L' => {
    for (let j = i - 1; j >= 0; j--) {
      const kind = kinds[j];
      if (kind === 'R' || kind === 'L') return kind;
    }
    return rtl ? 'R' : 'L';
  };
  const strong = (from: number, step: 1 | -1): 'R' | 'L' => {
    for (let i = from; i >= 0 && i < chars.length; i += step) {
      if (kinds[i] === 'L') return 'L';
      if (kinds[i] === 'R') return 'R';
      if (kinds[i] === 'N') return rtl ? 'R' : numberSide(i);
    }
    return rtl ? 'R' : 'L';
  };
  const levels = kinds.map((kind, i) => {
    if (kind === 'R') return 1;
    if (kind === 'L') return rtl ? 2 : 0;
    // Left to right in itself; in a left-to-right line it stays with the Latin unless Arabic comes before it.
    if (kind === 'N') return rtl || numberSide(i) === 'R' ? 2 : 0;
    const [left, right] = [strong(i - 1, -1), strong(i + 1, 1)];
    const side = left === right ? left : rtl ? 'R' : 'L';
    return side === 'R' ? 1 : base === 1 ? 2 : 0;
  });

  const out = chars.map((c, i) => ({ c, level: levels[i] }));
  for (let level = Math.max(0, ...levels); level >= 1; level--) {
    for (let i = 0; i < out.length; i++) {
      if (out[i].level < level) continue;
      let end = i;
      while (end + 1 < out.length && out[end + 1].level >= level) end++;
      out.splice(i, end - i + 1, ...out.slice(i, end + 1).reverse());
      i = end;
    }
  }
  return out.map((o) => o.c);
}
