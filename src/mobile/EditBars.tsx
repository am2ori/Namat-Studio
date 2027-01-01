/** Editing: the strip of tools at the bottom, the settings of the chosen tool right above it. */
import {
  ArrowUpRight,
  Calendar,
  Check,
  Circle,
  Eraser,
  Feather,
  Hand,
  Highlighter,
  Image as ImageIcon,
  MessageSquare,
  MousePointer2,
  PenTool,
  Square,
  Stamp,
  Type,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { ToolType } from '../types/pdf';
import { openSheet, setStyle, useMobileStore, type Strip } from './mobileStore';
import { DRAWING_TOOLS } from './useGestures';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FOCUS, SidewaysRow, TileButton, Toggle } from './ui';
import { useStrings, type Strings } from './strings';

const HIGHLIGHT_COLORS = ['#facc15', '#4ade80', '#f472b6', '#38bdf8'];
export const INK_COLORS = ['#0f172a', '#1d4ed8', '#dc2626', '#047857'];

interface Entry {
  id: string;
  icon: LucideIcon;
  word: (t: Strings) => string;
  /** The short form under the icon, when the word is long. */
  short?: (t: Strings) => string;
  tool?: ToolType;
  run?: 'signature' | 'stamp' | 'check' | 'cross' | 'date' | 'image';
}

const STRIPS: Record<Strip, Entry[]> = {
  comment: [
    { id: 'select', icon: MousePointer2, word: (t) => t.select, tool: 'select' },
    { id: 'highlight', icon: Highlighter, word: (t) => t.highlight, tool: 'highlight' },
    { id: 'pen', icon: PenTool, word: (t) => t.pen, tool: 'pen' },
    { id: 'note', icon: MessageSquare, word: (t) => t.note, tool: 'note' },
    { id: 'text', icon: Type, word: (t) => t.text, tool: 'text' },
    { id: 'rect', icon: Square, word: (t) => t.rect, tool: 'rect' },
    { id: 'circle', icon: Circle, word: (t) => t.circle, tool: 'circle' },
    { id: 'arrow', icon: ArrowUpRight, word: (t) => t.arrow, tool: 'arrow' },
    { id: 'whiteout', icon: Eraser, word: (t) => t.whiteout, tool: 'whiteout' },
    { id: 'hand', icon: Hand, word: (t) => t.hand, tool: 'hand' },
  ],
  fill: [
    { id: 'select', icon: MousePointer2, word: (t) => t.select, tool: 'select' },
    { id: 'text', icon: Type, word: (t) => t.text, tool: 'text' },
    { id: 'signature', icon: Feather, word: (t) => t.signature, run: 'signature' },
    { id: 'stamp', icon: Stamp, word: (t) => t.stamp, run: 'stamp' },
    { id: 'image', icon: ImageIcon, word: (t) => t.image, run: 'image' },
    { id: 'check', icon: Check, word: (t) => t.check, short: (t) => t.checkShort, run: 'check' },
    { id: 'cross', icon: X, word: (t) => t.cross, short: (t) => t.crossShort, run: 'cross' },
    { id: 'date', icon: Calendar, word: (t) => t.date, run: 'date' },
  ],
};

export function ToolSettings({ tool, inRow }: { tool: ToolType; inRow?: boolean }) {
  const t = useStrings();
  const style = useMobileStore((s) => s.styles[tool]);
  if (!style) return null;
  const colors = tool === 'highlight' ? HIGHLIGHT_COLORS : INK_COLORS;
  return (
    <div
      role="group"
      aria-label={t.settingsOfTool}
      className={`flex items-center justify-center gap-[8px] ${inRow ? '' : 'flex-wrap'}`}
    >
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          aria-label={t.colorName(color)}
          aria-pressed={style.color === color}
          onClick={() => setStyle(tool, { color })}
          className={`w-[48px] h-[48px] rounded-full flex items-center justify-center ${FOCUS}`}
        >
          <span
            aria-hidden="true"
            className={`w-[30px] h-[30px] rounded-full border border-black/20 dark:border-white/40 ${style.color === color ? 'ring-[3px] ring-offset-2 ring-stone-900 dark:ring-white ring-offset-[#FAF9F6] dark:ring-offset-[#14161D]' : ''}`}
            style={{ backgroundColor: color }}
          />
        </button>
      ))}
      <button
        type="button"
        aria-label={t.sizeButton(style.size)}
        onClick={() => setStyle(tool, { size: (style.size + 1) % 3 })}
        className={`min-w-[48px] min-h-[48px] rounded-xl border border-stone-300 dark:border-white/25 flex items-center justify-center gap-[4px] px-[8px] font-extrabold ${FOCUS}`}
      >
        <span
          aria-hidden="true"
          className="rounded-full bg-current"
          style={{ width: 6 + style.size * 5, height: 6 + style.size * 5 }}
        />
        <span aria-hidden="true">{t.sizeShort[style.size]}</span>
      </button>
    </div>
  );
}

export interface EditBarsProps {
  strip: Strip;
  activeTool: ToolType;
  onTool: (tool: ToolType) => void;
  onQuickInsert: (kind: 'check' | 'cross' | 'date') => void;
  onPickImage?: () => void;
  /** Beside the page instead of under it, for low windows. */
  side?: boolean;
}

export function EditBars({ strip, activeTool, onTool, onQuickInsert, onPickImage, side }: EditBarsProps) {
  const t = useStrings();
  const penSeen = useMobileStore((s) => s.penSeen);
  const fingerDraws = useMobileStore((s) => s.fingerDraws);
  const run = (what: NonNullable<Entry['run']>) => {
    if (what === 'signature') openSheet('signature');
    else if (what === 'stamp') openSheet('stamps');
    else if (what === 'image') onPickImage?.();
    else onQuickInsert(what);
  };
  const entries = STRIPS[strip].filter((entry) => entry.run !== 'image' || onPickImage);
  const half = Math.ceil(entries.length / 2);

  // Rows under each other, unless they would take more than half of what is under the head: then each is one row that
  // is pushed sideways. They are measured as rows first, before anything is painted, whenever the room changes.
  const section = useRef<HTMLElement | null>(null);
  const letter = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState('');
  const hasSettings = useMobileStore((s) => Boolean(s.styles[activeTool]));
  const asked = `${room} ${strip} ${entries.length} ${hasSettings} ${penSeen && DRAWING_TOOLS.has(activeTool)}`;
  const [verdict, setVerdict] = useState({ asked: '', low: false });
  const low = !side && verdict.asked === asked && verdict.low;
  useEffect(() => {
    const column = section.current?.closest<HTMLElement>('[data-reader-column]');
    if (!column) return;
    const look = () => setRoom(`${column.clientWidth}x${column.clientHeight}@${letter.current!.offsetWidth}`);
    const sizes = new ResizeObserver(look);
    sizes.observe(column);
    sizes.observe(letter.current!); // as wide as a letter is high: the system's text size
    return () => sizes.disconnect();
  }, [side]);
  useLayoutEffect(() => {
    const own = section.current;
    const column = own?.closest<HTMLElement>('[data-reader-column]');
    if (side || !own || !column || verdict.asked === asked) return;
    const head = column.querySelector('header')?.offsetHeight ?? 0;
    setVerdict({ asked, low: own.offsetHeight > (column.clientHeight - head) / 2 });
  }, [side, asked, verdict]);

  const settings = (
    <>
      <ToolSettings tool={activeTool} inRow={low} />
      {penSeen && DRAWING_TOOLS.has(activeTool) && (
        <Toggle
          label={t.fingerDraws}
          checked={fingerDraws}
          onChange={(on) => useMobileStore.setState({ fingerDraws: on })}
        />
      )}
    </>
  );
  const button = (entry: Entry) => (
    <TileButton
      key={entry.id}
      icon={entry.icon}
      label={(entry.short ?? entry.word)(t)}
      full={entry.short && entry.word(t)}
      aria-pressed={entry.tool ? activeTool === entry.tool : undefined}
      onClick={() => (entry.tool ? onTool(entry.tool) : run(entry.run!))}
      className={side ? undefined : 'max-w-[96px]'}
    />
  );
  return (
    <section
      ref={section}
      aria-label={t.editing}
      className={`shrink-0 bg-[#FAF9F6] dark:bg-[#14161D] border-stone-200 dark:border-white/10 flex gap-[8px] p-[8px] pb-[max(8px,var(--safe-bottom))] pe-[max(8px,var(--safe-end))] ${
        side
          ? 'flex-row items-start border-s overflow-y-auto min-h-0 pt-[max(8px,var(--safe-top))]'
          : 'flex-col border-t ps-[max(8px,var(--safe-start))]'
      }`}
    >
      <div ref={letter} aria-hidden="true" className="absolute w-[1rem] h-0" />
      {low ? (
        <>
          {(hasSettings || (penSeen && DRAWING_TOOLS.has(activeTool))) && (
            <SidewaysRow>{settings}</SidewaysRow>
          )}
          <SidewaysRow>
            <div role="toolbar" aria-label={t.toolStrip} className="flex gap-[8px] [&>*]:shrink-0">
              {entries.map(button)}
            </div>
          </SidewaysRow>
        </>
      ) : (
        <>
          <div className={side ? 'w-[104px] flex flex-col items-center gap-[8px] empty:hidden' : 'contents'}>
            {settings}
          </div>
          <div className={side ? undefined : '[container-type:inline-size]'}>
            <div
              role="toolbar"
              aria-label={t.toolStrip}
              aria-orientation={side ? 'vertical' : undefined}
              className={
                // Beside the page the two columns are as wide as their words, also in large text.
                side
                  ? 'grid grid-cols-[repeat(2,minmax(72px,auto))] gap-[8px]'
                  : 'flex flex-wrap justify-center gap-[8px]'
              }
            >
              {/* Where they do not fit into one row: two of the same length, not a full one and what is left of it. */}
              {[entries.slice(0, half), entries.slice(half)].map((part) => (
                <div
                  key={part[0].id}
                  className={
                    side
                      ? 'contents'
                      : 'basis-full flex flex-wrap justify-center gap-[8px] [@container_(min-width:640px)]:contents'
                  }
                >
                  {part.map(button)}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
