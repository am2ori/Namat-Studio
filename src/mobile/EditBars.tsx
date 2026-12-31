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
import { FOCUS, TileButton } from './ui';
import { useStrings, type Strings } from './strings';

const HIGHLIGHT_COLORS = ['#facc15', '#4ade80', '#f472b6', '#38bdf8'];
export const INK_COLORS = ['#0f172a', '#1d4ed8', '#dc2626', '#047857'];

interface Entry {
  id: string;
  icon: LucideIcon;
  word: (t: Strings) => string;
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
    { id: 'check', icon: Check, word: (t) => t.check, run: 'check' },
    { id: 'cross', icon: X, word: (t) => t.cross, run: 'cross' },
    { id: 'date', icon: Calendar, word: (t) => t.date, run: 'date' },
  ],
};

export function ToolSettings({ tool }: { tool: ToolType }) {
  const t = useStrings();
  const style = useMobileStore((s) => s.styles[tool]);
  if (!style) return null;
  const colors = tool === 'highlight' ? HIGHLIGHT_COLORS : INK_COLORS;
  return (
    <div
      role="group"
      aria-label={t.settingsOfTool}
      className="flex flex-wrap items-center justify-center gap-[8px]"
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
  onPickImage: () => void;
}

export function EditBars({ strip, activeTool, onTool, onQuickInsert, onPickImage }: EditBarsProps) {
  const t = useStrings();
  const run = (what: NonNullable<Entry['run']>) => {
    if (what === 'signature') openSheet('signature');
    else if (what === 'stamp') openSheet('stamps');
    else if (what === 'image') onPickImage();
    else onQuickInsert(what);
  };
  return (
    <section
      aria-label={t.editing}
      className="shrink-0 border-t border-stone-200 dark:border-white/10 bg-[#FAF9F6] dark:bg-[#14161D] px-[8px] pt-[8px] pb-[max(8px,env(safe-area-inset-bottom))] ps-[max(8px,env(safe-area-inset-left))] pe-[max(8px,env(safe-area-inset-right))] flex flex-col gap-[8px]"
    >
      <ToolSettings tool={activeTool} />
      <div role="toolbar" aria-label={t.toolStrip} className="flex flex-wrap justify-center gap-[8px]">
        {STRIPS[strip].map((entry) => (
          <TileButton
            key={entry.id}
            icon={entry.icon}
            label={entry.word(t)}
            aria-pressed={entry.tool ? activeTool === entry.tool : undefined}
            onClick={() => (entry.tool ? onTool(entry.tool) : run(entry.run!))}
            className="max-w-[96px]"
          />
        ))}
      </div>
    </section>
  );
}
