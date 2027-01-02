import { useEffect, useState } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import { currentOutlineEntry, loadOutline, type OutlineEntry } from '../../services/outline';
import { useStrings } from '../strings';

/** The document's own bookmarks, every level indented under the one above it. */
export function OutlineList({
  doc,
  currentPage,
  onJump,
}: {
  doc: pdfjsLib.PDFDocumentProxy | null;
  currentPage: number;
  onJump: (page: number) => void;
}) {
  const t = useStrings();
  const [entries, setEntries] = useState<OutlineEntry[] | null>(null);
  useEffect(() => {
    let active = true;
    if (doc) void loadOutline(doc).then((found) => active && setEntries(found));
    return () => {
      active = false;
    };
  }, [doc]);
  if (!entries) return <p role="status">…</p>;
  if (entries.length === 0) return <p>{t.noOutline}</p>;
  const current = currentOutlineEntry(entries, currentPage);
  const list = (items: OutlineEntry[], depth: number) => (
    <ul className="flex flex-col gap-[8px]">
      {items.map((entry, i) => (
        <li key={i} className="flex flex-col gap-[8px]">
          <button
            type="button"
            disabled={entry.pageNumber === null}
            aria-current={entry === current ? 'location' : undefined}
            onClick={() => entry.pageNumber !== null && onJump(entry.pageNumber)}
            style={{ paddingInlineStart: depth * 16 }}
            className={`w-full min-h-[48px] rounded-xl py-[6px] flex items-center gap-[8px] text-start disabled:opacity-50 ${entry === current ? 'bg-rose-100 dark:bg-rose-950 font-extrabold' : 'font-bold'}`}
          >
            <span className="flex-1 min-w-0">
              <span dir="auto" className="block w-fit max-w-full break-words">
                {entry.title}
              </span>
            </span>
            {entry.pageNumber !== null && <span className="tabular-nums text-sm">{entry.pageNumber}</span>}
          </button>
          {entry.items.length > 0 && list(entry.items, depth + 1)}
        </li>
      ))}
    </ul>
  );
  return list(entries, 0);
}
