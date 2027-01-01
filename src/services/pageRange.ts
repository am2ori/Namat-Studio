/**
 * Turns "1-3, 5, 8-" into page numbers. A range with no end runs to the last page and one with no start
 * begins at page 1; "5-3" is 5, 4, 3. Out-of-range numbers are clamped away; the pages keep the order
 * they were typed in, and one named twice stands at its first place.
 * Returns an empty list when nothing valid was typed. Arabic-Indic digits and the Arabic comma are accepted.
 */
export function parsePageRange(input: string, totalPages: number): number[] {
  const normalized = input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[،؛;\s]+/g, ',')
    .replace(/[–—]/g, '-');

  const pages = new Set<number>();
  for (const part of normalized.split(',')) {
    if (!part) continue;
    const match = /^(\d*)-(\d*)$/.exec(part);
    if (match) {
      const from = match[1] ? Number(match[1]) : 1;
      const to = match[2] ? Number(match[2]) : totalPages;
      if (match[1] && match[2] && from > to)
        for (let p = Math.min(totalPages, from); p >= Math.max(1, to); p--) pages.add(p);
      else for (let p = Math.max(1, from); p <= Math.min(totalPages, to); p++) pages.add(p);
    } else if (/^\d+$/.test(part)) {
      const p = Number(part);
      if (p >= 1 && p <= totalPages) pages.add(p);
    }
  }
  return [...pages];
}
