/** What can be done with the chosen mark, shown beside it. */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { AArrowDown, AArrowUp, Copy, Edit3, Maximize2, Minimize2, Palette, Trash2 } from 'lucide-react';
import type { PdfAnnotation } from '../types/pdf';
import { resizeAnnotationPatch } from '../services/annotationGeometry';
import { openSheet } from './mobileStore';
import { IconButton } from './ui';
import { HIGHLIGHT_COLORS, INK_COLORS } from './EditBars';
import { useStrings } from './strings';

export interface MarkBarProps {
  area: RefObject<HTMLElement | null>;
  mark: PdfAnnotation;
  onUpdate: (id: string, patch: Partial<PdfAnnotation>) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
}

export function MarkBar({ area, mark, onUpdate, onDuplicate, onDelete }: MarkBarProps) {
  const t = useStrings();
  const ref = useRef<HTMLDivElement | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const placed = useRef<{ left: number; top: number } | null>(null);
  const words = mark.type === 'text' || mark.type === 'note';
  const coloured = ['text', 'rect', 'circle', 'arrow', 'pen', 'highlight'].includes(mark.type);

  const follow = () => {
    const viewport = area.current;
    const bar = ref.current;
    const target = viewport?.querySelector(`[data-annotation-id="${mark.id}"]`);
    const frame = bar?.offsetParent;
    if (!viewport || !bar || !target || !frame) return;
    const m = target.getBoundingClientRect();
    const f = frame.getBoundingClientRect();
    const v = viewport.getBoundingClientRect();
    const width = bar.offsetWidth;
    const height = bar.offsetHeight;
    const left =
      Math.max(v.left + 8, Math.min(v.right - width - 8, m.left + m.width / 2 - width / 2)) - f.left;
    // Above the mark, else below it (clear of the handle), else at the upper edge of what is visible.
    let top = m.top - height - 12;
    if (top < v.top + 4) top = m.bottom + 32;
    top = Math.max(v.top + 4, Math.min(v.bottom - height - 4, top)) - f.top;
    // Set only when it really moves: a call on every render, even with the same value, can go on forever.
    const old = placed.current;
    if (old && Math.abs(old.left - left) < 1 && Math.abs(old.top - top) < 1) return;
    placed.current = { left, top };
    setPlace(placed.current);
  };

  useLayoutEffect(follow);
  useEffect(() => {
    const viewport = area.current;
    let frame = 0;
    const again = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(follow);
    };
    viewport?.addEventListener('scroll', again, { passive: true });
    window.addEventListener('resize', again);
    // A page that is still being drawn moves its marks without anything else changing.
    const watcher = new ResizeObserver(again);
    if (viewport?.firstElementChild) watcher.observe(viewport.firstElementChild);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener('scroll', again);
      window.removeEventListener('resize', again);
      watcher.disconnect();
    };
  });

  const resize = (factor: number) => {
    if (words) {
      onUpdate(mark.id, {
        fontSize: Math.max(10, Math.min(52, (mark.fontSize || 16) + (factor > 1 ? 2 : -2))),
      });
      return;
    }
    const width = Math.max(0.05, Math.min(1 - mark.x, mark.width * factor));
    const height = Math.max(0.03, Math.min(1 - mark.y, mark.height * factor));
    onUpdate(mark.id, resizeAnnotationPatch(mark, width, height));
  };
  const nextColor = () => {
    // A line under or through the words is ink; what lies over them has to let them through.
    const over = mark.type === 'highlight' && !mark.markStyle;
    const colors = over ? HIGHLIGHT_COLORS : INK_COLORS;
    onUpdate(mark.id, { color: colors[(colors.indexOf(mark.color) + 1) % colors.length] });
  };

  return (
    <div
      ref={ref}
      id="mark-bar"
      role="toolbar"
      aria-label={t.markActions}
      onPointerDown={(e) => e.stopPropagation()}
      // Back to the mark it belongs to.
      onKeyDown={(e) => {
        if (e.key !== 'Tab' || !e.shiftKey || e.target !== e.currentTarget.querySelector('button')) return;
        const own = `[data-annotation-id="${mark.id}"] [data-mark-button]`;
        area.current?.querySelector<HTMLElement>(own)?.focus();
        e.preventDefault();
      }}
      className="absolute z-30 flex flex-wrap justify-center gap-[8px] p-[4px] rounded-2xl bg-white dark:bg-[#1c1f29] border border-stone-300 dark:border-white/20 shadow-xl max-w-[calc(100%-16px)] w-max"
      style={place ? { left: place.left, top: place.top } : { left: 8, top: 8, visibility: 'hidden' }}
    >
      {words && <IconButton icon={Edit3} label={t.editText} onClick={() => openSheet('text', mark.id)} />}
      {coloured && <IconButton icon={Palette} label={t.changeColor} onClick={nextColor} />}
      <IconButton
        icon={words ? AArrowUp : Maximize2}
        label={words ? t.biggerText : t.bigger}
        onClick={() => resize(1.15)}
      />
      <IconButton
        icon={words ? AArrowDown : Minimize2}
        label={words ? t.smallerText : t.smaller}
        onClick={() => resize(0.87)}
      />
      <IconButton icon={Copy} label={t.duplicate} onClick={() => onDuplicate(mark.id)} />
      <IconButton
        icon={Trash2}
        label={t.delete}
        onClick={() => onDelete(mark.id)}
        className="text-rose-700 dark:text-rose-300"
      />
    </div>
  );
}
