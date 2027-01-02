/** Phones: what tells files of one name apart in a list. A file's place there is a reference that says nothing. */

/**
 * For each item whose name another one has too: the facts in which they differ, and a number where all are the same.
 * `facts` are asked in order; as few are used as it takes.
 */
export function tellApart<T extends { id: string }>(
  items: T[],
  name: (item: T) => string,
  facts: ((item: T) => string)[]
): Map<string, string> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(name(item), [...(groups.get(name(item)) ?? []), item]);
  const out = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const words = group.map(() => [] as string[]);
    const distinct = () => new Set(words.map((w) => w.join(' · '))).size === group.length;
    for (const fact of facts) {
      if (distinct()) break;
      const said = group.map(fact);
      if (new Set(said).size > 1) said.forEach((s, i) => words[i].push(s));
    }
    const seen = new Map<string, number>();
    group.forEach((item, i) => {
      const text = words[i].join(' · ');
      const nth = (seen.get(text) ?? 0) + 1;
      seen.set(text, nth);
      const alike = words.filter((w) => w.join(' · ') === text).length > 1;
      out.set(item.id, [text, alike ? `(${nth})` : ''].filter(Boolean).join(' '));
    });
  }
  return out;
}
