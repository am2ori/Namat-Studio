/**
 * A line of text in the order its characters stand on the page from left to right: how text lies in a PDF, and what its
 * readers turn back into the order it is read in.
 *
 * The Unicode Bidirectional Algorithm (UAX #9) for one line without explicit embeddings or isolates: the weak types
 * (W1–W7), paired brackets (N0), neutrals (N1–N2), implicit levels (I1–I2) and reordering (L1–L2). Characters stay the
 * ones that were typed: nothing is painted, so brackets are not mirrored, and a mark goes before its letter, which is
 * what readers undo.
 */
type Kind = 'L' | 'R' | 'AL' | 'EN' | 'AN' | 'ES' | 'ET' | 'CS' | 'NSM' | 'BN' | 'S' | 'WS' | 'ON';

function kindOf(char: string): Kind {
  const code = char.codePointAt(0)!;
  if (code === 0x200f) return 'R';
  if (code === 0x200e) return 'L';
  if ((code >= 0x30 && code <= 0x39) || (code >= 0x6f0 && code <= 0x6f9)) return 'EN';
  if (/[\u00b2\u00b3\u00b9\u2070-\u2079\u2080-\u2089]/.test(char)) return 'EN';
  if (/[\u0600-\u0605\u0660-\u0669\u066b\u066c\u06dd\u08e2]/.test(char)) return 'AN';
  if (/\p{Mn}|\p{Me}/u.test(char)) return 'NSM';
  if (/[+\-\u207a\u207b\u208a\u208b\u2212]/.test(char)) return 'ES';
  if (/[#$%\u00a2-\u00a5\u00b0\u00b1\u066a\u2030-\u2034\u20a0-\u20c0]/.test(char)) return 'ET';
  if (/[,./:\u00a0\u060c\u2044\u202f]/.test(char)) return 'CS';
  if (char === '\t') return 'S';
  if (/\s/.test(char)) return 'WS';
  if (/[\u0590-\u05ff\u07c0-\u085f\ufb1d-\ufb4f]/.test(char))
    return /\p{L}|[\u05be\u05c0\u05c3\u05c6]/u.test(char) ? 'R' : 'ON';
  if (
    /[\u0608\u060b\u060d\u061b-\u064a\u066d-\u06d5\u06e5\u06e6\u06ee\u06ef\u06fa-\u074f\u0750-\u077f\u08a0-\u08c9\ufb50-\ufd3d\ufd50-\ufdfc\ufe70-\ufefc]/.test(
      char
    )
  )
    return 'AL';
  if (/\p{Cf}|\p{Cc}/u.test(char)) return 'BN';
  return /\p{L}|\p{N}|\p{Mc}/u.test(char) ? 'L' : 'ON';
}

const BRACKETS: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

export function visualOrder(line: string, rtl: boolean): string[] {
  const chars = Array.from(line);
  const original = chars.map(kindOf);
  const embedding: number = rtl ? 1 : 0;
  const side: Kind = rtl ? 'R' : 'L';
  // What the rules look at: the characters that take no part (BN) are left out.
  const at = chars.map((_, i) => i).filter((i) => original[i] !== 'BN');
  const kinds = at.map((i) => original[i]) as Kind[];
  const n = kinds.length;

  // W1: a mark is what it stands on.
  for (let i = 0; i < n; i++) if (kinds[i] === 'NSM') kinds[i] = i ? kinds[i - 1] : side;
  // W2, W3: digits after Arabic letters are Arabic digits; Arabic letters are right to left.
  let strong: Kind = side;
  for (let i = 0; i < n; i++) {
    if (kinds[i] === 'L' || kinds[i] === 'R' || kinds[i] === 'AL') strong = kinds[i];
    else if (kinds[i] === 'EN' && strong === 'AL') kinds[i] = 'AN';
  }
  for (let i = 0; i < n; i++) if (kinds[i] === 'AL') kinds[i] = 'R';
  // W4: one sign between two numbers of a kind belongs to them.
  for (let i = 1; i < n - 1; i++) {
    const [before, after] = [kinds[i - 1], kinds[i + 1]];
    if (before !== after) continue;
    if (kinds[i] === 'ES' && before === 'EN') kinds[i] = 'EN';
    if (kinds[i] === 'CS' && (before === 'EN' || before === 'AN')) kinds[i] = before;
  }
  // W5: percent and currency signs beside a European number are part of it.
  for (let i = 0; i < n; i++) {
    if (kinds[i] !== 'ET') continue;
    let end = i;
    while (end + 1 < n && kinds[end + 1] === 'ET') end++;
    if (kinds[i - 1] === 'EN' || kinds[end + 1] === 'EN') kinds.fill('EN', i, end + 1);
    i = end;
  }
  // W6: what is left of the signs is neutral.
  for (let i = 0; i < n; i++) if (['ES', 'ET', 'CS'].includes(kinds[i])) kinds[i] = 'ON';
  // W7: a European number after Latin counts as Latin.
  strong = side;
  for (let i = 0; i < n; i++) {
    if (kinds[i] === 'L' || kinds[i] === 'R') strong = kinds[i];
    else if (kinds[i] === 'EN' && strong === 'L') kinds[i] = 'L';
  }

  const directionOf = (kind: Kind | undefined): Kind | null =>
    kind === 'L' ? 'L' : kind === 'R' || kind === 'EN' || kind === 'AN' ? 'R' : null;

  // N0: a pair of brackets goes one way, by what stands inside it and before it.
  const open: { close: string; index: number }[] = [];
  const pairs: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    if (kinds[i] !== 'ON') continue;
    const char = chars[at[i]];
    if (BRACKETS[char]) open.push({ close: BRACKETS[char], index: i });
    else {
      for (let j = open.length - 1; j >= 0; j--) {
        if (open[j].close !== char) continue;
        pairs.push([open[j].index, i]);
        open.length = j;
        break;
      }
    }
  }
  for (const [from, to] of pairs.sort((a, b) => a[0] - b[0])) {
    const inside = kinds.slice(from + 1, to).map(directionOf);
    let way: Kind | null = null;
    if (inside.includes(side)) way = side;
    else if (inside.some(Boolean)) {
      // Only the other way inside: it counts if it also stands before, else the line's own.
      let before: Kind = side;
      for (let j = from - 1; j >= 0; j--) {
        const direction = directionOf(kinds[j]);
        if (direction) {
          before = direction;
          break;
        }
      }
      way = before === side ? side : rtl ? 'L' : 'R';
    }
    if (!way) continue;
    for (const index of [from, to]) {
      kinds[index] = way;
      // Marks on a bracket go with it.
      for (let j = index + 1; j < n && original[at[j]] === 'NSM'; j++) kinds[j] = way;
    }
  }

  // N1, N2: neutrals take the direction both neighbours have, else the line's.
  for (let i = 0; i < n; i++) {
    if (!['WS', 'ON', 'S'].includes(kinds[i])) continue;
    let end = i;
    while (end + 1 < n && ['WS', 'ON', 'S'].includes(kinds[end + 1])) end++;
    const before = i ? directionOf(kinds[i - 1]) : side;
    const after = end + 1 < n ? directionOf(kinds[end + 1]) : side;
    kinds.fill(before === after && before ? before : side, i, end + 1);
    i = end;
  }

  // I1, I2: the level of each character; odd levels run right to left.
  const levels = chars.map(() => embedding);
  at.forEach((index, i) => {
    const kind = kinds[i];
    if (!rtl) levels[index] = kind === 'R' ? 1 : kind === 'AN' || kind === 'EN' ? 2 : 0;
    else levels[index] = kind === 'R' ? 1 : 2;
  });
  // A character that takes no part stays beside the one before it.
  original.forEach((kind, i) => {
    if (kind === 'BN') levels[i] = i ? levels[i - 1] : embedding;
  });
  // L1: spaces at the end of the line, and tabs with the spaces before them, stand at the line's own level.
  let trailing = true;
  for (let i = chars.length - 1; i >= 0; i--) {
    if (original[i] === 'S') trailing = true;
    else if (original[i] !== 'WS' && original[i] !== 'BN') trailing = false;
    if (trailing) levels[i] = embedding;
  }

  // L2: from the highest level down, turn round every run of at least that level.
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
