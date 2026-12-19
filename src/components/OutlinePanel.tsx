import React from 'react';
import { ChevronRight } from 'lucide-react';
import type { OutlineEntry } from '../services/outline';

interface OutlinePanelProps {
  entries: OutlineEntry[];
  current: OutlineEntry | null;
  onJumpToPage: (pageNumber: number) => void;
}

const OutlineNode: React.FC<{
  entry: OutlineEntry;
  depth: number;
  current: OutlineEntry | null;
  onJumpToPage: (pageNumber: number) => void;
}> = ({ entry, depth, current, onJumpToPage }) => {
  const [open, setOpen] = React.useState(depth < 2);
  const hasChildren = entry.items.length > 0;
  const isCurrent = current === entry;
  const target = entry.pageNumber;

  return (
    <li>
      <div
        className={`flex items-center gap-1 rounded-lg ${
          isCurrent ? 'bg-rose-50 dark:bg-rose-950/35' : 'hover:bg-stone-100 dark:hover:bg-white/5'
        }`}
        style={{ paddingInlineStart: depth * 10 }}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="p-1 text-slate-400 shrink-0"
          >
            <ChevronRight
              className={`w-3 h-3 transition-transform rtl:rotate-180 ${open ? 'rotate-90 rtl:rotate-90' : ''}`}
            />
          </button>
        ) : (
          <span className="w-5 shrink-0" />
        )}
        <button
          type="button"
          disabled={target === null}
          onClick={() => target !== null && onJumpToPage(target)}
          className={`flex-1 min-w-0 flex items-baseline gap-2 py-1.5 pe-2 text-start text-xs disabled:opacity-50 ${
            isCurrent ? 'font-extrabold text-[#E11D48]' : 'font-semibold text-slate-700 dark:text-slate-300'
          }`}
        >
          <span className="truncate">{entry.title}</span>
          {target !== null && (
            <span className="ms-auto text-[10px] text-slate-400 tabular-nums">{target}</span>
          )}
        </button>
      </div>
      {hasChildren && open && (
        <ul>
          {entry.items.map((child, i) => (
            <OutlineNode
              key={i}
              entry={child}
              depth={depth + 1}
              current={current}
              onJumpToPage={onJumpToPage}
            />
          ))}
        </ul>
      )}
    </li>
  );
};

/** The document's own bookmarks as a collapsible tree; clicking one jumps to its page. */
export const OutlinePanel: React.FC<OutlinePanelProps> = ({ entries, current, onJumpToPage }) => (
  <ul className="flex-1 overflow-y-auto p-2" data-testid="outline-panel">
    {entries.map((entry, i) => (
      <OutlineNode key={i} entry={entry} depth={0} current={current} onJumpToPage={onJumpToPage} />
    ))}
  </ul>
);

export default OutlinePanel;
