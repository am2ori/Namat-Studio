/**
 * The building blocks. Everything that can be pressed is at least 48 by 48 CSS pixels (given in pixels, so that a large
 * system font makes the words larger, not the gaps), with 8 pixels to its neighbours.
 */
import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, X, type LucideIcon } from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { closeSheet, useMobileStore, type SheetName } from './mobileStore';
import { useStrings } from './strings';
import { useShortLayout, useWideLayout } from './useLayout';

export const FOCUS = 'focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-rose-600';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

export function IconButton({
  icon: Icon,
  label,
  className = '',
  mirrored,
  ...rest
}: ButtonProps & { icon: LucideIcon; label: string; mirrored?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`shrink-0 min-w-[48px] min-h-[48px] rounded-xl flex items-center justify-center active:bg-black/10 dark:active:bg-white/15 disabled:opacity-35 aria-pressed:bg-rose-100 aria-pressed:text-rose-800 dark:aria-pressed:bg-rose-950 dark:aria-pressed:text-rose-200 ${FOCUS} ${className}`}
      {...rest}
    >
      <Icon aria-hidden="true" className={`w-6 h-6 ${mirrored ? 'rtl:-scale-x-100' : ''}`} />
    </button>
  );
}

/** A button with its icon above its word: the bottom bar, the tool strip, the actions under the page grid. */
export function TileButton({
  icon: Icon,
  label,
  badge,
  badgeLabel,
  full,
  className = '',
  ...rest
}: ButtonProps & {
  icon: LucideIcon;
  /** One word or two that fit on one line. */
  label: string;
  /** What a screen reader says, when the word under the icon is a short form of it. */
  full?: string;
  badge?: boolean;
  badgeLabel?: string;
}) {
  const t = useStrings();
  return (
    <button
      type="button"
      aria-label={full && (badge && badgeLabel ? `${full}${t.comma}${badgeLabel}` : full)}
      className={`relative flex-1 basis-[3.5rem] min-w-fit min-h-[56px] rounded-xl px-[2px] py-[4px] flex flex-col items-center justify-center gap-[2px] text-xs font-bold leading-tight text-center active:bg-black/10 dark:active:bg-white/15 disabled:opacity-35 aria-pressed:bg-rose-100 aria-pressed:text-rose-800 dark:aria-pressed:bg-rose-950 dark:aria-pressed:text-rose-200 ${FOCUS} ${className}`}
      {...rest}
    >
      <span className="relative">
        <Icon aria-hidden="true" className="w-6 h-6" />
        {badge && (
          <span
            aria-hidden="true"
            className="absolute -top-[2px] -end-[6px] w-[10px] h-[10px] rounded-full bg-rose-600 ring-2 ring-white dark:ring-[#14161D]"
          />
        )}
      </span>
      <span data-tile-label className="whitespace-nowrap">
        {label}
      </span>
      {badge && badgeLabel && <span className="sr-only !m-0">{badgeLabel}</span>}
    </button>
  );
}

/**
 * A row whose words begin and end on the same lines as the fields of a sheet, with room around them for the shade of a
 * pressed or chosen row.
 */
const BLEED = 'w-[calc(100%+16px)] -mx-[8px] px-[8px] shrink-0';

/** A wide row in a sheet. */
export function Row({
  icon: Icon,
  label,
  detail,
  danger,
  className = '',
  ...rest
}: ButtonProps & { icon?: LucideIcon; label: string; detail?: string; danger?: boolean }) {
  return (
    <button
      type="button"
      className={`${BLEED} min-h-[52px] [@media(max-height:700px)]:min-h-[48px] rounded-xl py-[8px] [@media(max-height:700px)]:py-[4px] flex items-center gap-[12px] text-start font-bold active:bg-black/10 dark:active:bg-white/15 disabled:opacity-35 aria-pressed:bg-rose-100 aria-pressed:text-rose-800 dark:aria-pressed:bg-rose-950 dark:aria-pressed:text-rose-200 ${danger ? 'text-rose-700 dark:text-rose-300' : ''} ${FOCUS} ${className}`}
      {...rest}
    >
      {Icon && <Icon aria-hidden="true" className="w-6 h-6 shrink-0" />}
      <span className="flex-1 min-w-0 break-words">
        {label}
        {detail && (
          <span className="block text-sm font-medium text-stone-600 dark:text-stone-400">{detail}</span>
        )}
      </span>
    </button>
  );
}

/** A switch as a whole row. */
export function Toggle({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`${BLEED} min-h-[52px] [@media(max-height:700px)]:min-h-[48px] rounded-xl py-[8px] [@media(max-height:700px)]:py-[4px] flex items-center gap-[12px] text-start font-bold disabled:opacity-35 ${FOCUS}`}
    >
      <span className="flex-1 min-w-0 break-words">
        <bdi>{label}</bdi>
      </span>
      <span
        aria-hidden="true"
        className={`shrink-0 w-[48px] h-[28px] rounded-full p-[3px] flex ${checked ? 'bg-rose-600 justify-end' : 'bg-stone-400 dark:bg-stone-600 justify-start'}`}
      >
        <span className="w-[22px] h-[22px] rounded-full bg-white" />
      </span>
    </button>
  );
}

/** One of a few: segmented buttons that wrap when the words are large. */
export function Choices<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <div aria-hidden="true" className="pb-[4px] text-sm font-bold text-stone-600 dark:text-stone-400">
        {label}
      </div>
      <div className="flex flex-wrap gap-[8px]">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={value === o.id}
            onClick={() => onChange(o.id)}
            className={`flex-1 basis-[5.5rem] min-h-[48px] min-w-[48px] rounded-xl border px-[8px] py-[4px] font-bold ${value === o.id ? 'border-rose-700 bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-100' : 'border-stone-300 dark:border-white/20'} ${FOCUS}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export const FIELD =
  'w-full min-h-[48px] rounded-xl border border-stone-400 dark:border-white/30 bg-white dark:bg-[#0B0C0F] px-[12px] py-[8px] text-base font-bold select-text';

export const PRIMARY = `w-full min-h-[52px] rounded-xl bg-rose-700 text-white font-extrabold px-[16px] py-[8px] flex items-center justify-center gap-[8px] disabled:opacity-45 ${FOCUS}`;

/**
 * The handlers of what lies over the screen behind a sheet or a dialog. A click counts only when its press also began
 * there: the tap or the resting finger that opened the sheet from the page ends on top of it, and must neither close it
 * nor press something in it. (A click from a keyboard or a screen reader has no press, and `detail` 0.) A press beside
 * the sheet closes it.
 */
export function useOutsidePress(close: () => void) {
  const began = useRef<EventTarget | null>(null);
  return {
    onPointerDownCapture: (e: React.PointerEvent) => {
      began.current = e.target;
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (e.detail !== 0 && !began.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    onClick: (e: React.MouseEvent) => {
      if (began.current === e.currentTarget && e.target === e.currentTarget) close();
    },
  };
}

/**
 * One row that is pushed sideways, for where rows under each other would take the page's room. An edge fades and points
 * onwards for as long as there is more behind it.
 */
export function SidewaysRow({ children }: { children: ReactNode }) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const [more, setMore] = useState({ before: false, after: false });
  const look = useCallback(() => {
    const box = scroller.current;
    if (!box) return;
    // Right to left, the scroll position goes below zero.
    const gone = Math.abs(box.scrollLeft);
    const next = { before: gone > 1, after: box.scrollWidth - box.clientWidth - gone > 1 };
    setMore((was) => (was.before === next.before && was.after === next.after ? was : next));
  }, []);
  useEffect(() => {
    const box = scroller.current!;
    const sizes = new ResizeObserver(look);
    sizes.observe(box);
    for (const child of box.children) sizes.observe(child);
    return () => sizes.disconnect();
  });

  const hint =
    'pointer-events-none absolute inset-y-0 w-[32px] flex items-center from-[#FAF9F6] from-40% to-transparent dark:from-[#14161D]';
  return (
    <div className="relative min-w-0">
      <div
        ref={scroller}
        onScroll={look}
        data-pushed-sideways
        className="overflow-x-auto overscroll-contain flex gap-[8px] items-center [&>*]:shrink-0 [scrollbar-width:none]"
      >
        {children}
      </div>
      {more.before && (
        <div
          aria-hidden="true"
          data-testid="more-before"
          className={`${hint} start-0 justify-start bg-gradient-to-r rtl:bg-gradient-to-l`}
        >
          <ChevronLeft className="w-6 h-6 rtl:-scale-x-100" />
        </div>
      )}
      {more.after && (
        <div
          aria-hidden="true"
          data-testid="more-after"
          className={`${hint} end-0 justify-end bg-gradient-to-l rtl:bg-gradient-to-r`}
        >
          <ChevronRight className="w-6 h-6 rtl:-scale-x-100" />
        </div>
      )}
    </div>
  );
}

/**
 * What a sheet holds. Where it does not all fit, its lower edge fades and points down for as long as there is more: a
 * list that happens to end at a row's edge would look complete.
 */
function SheetBody({ titleId, children }: { titleId: string; children: ReactNode }) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const [more, setMore] = useState(false);
  const look = useCallback(() => {
    const box = scroller.current;
    if (box) setMore(box.scrollHeight - box.clientHeight - box.scrollTop > 1);
  }, []);
  useEffect(() => {
    // Told at once when observing starts, and again when the window or what is held changes its size.
    const box = scroller.current!;
    const sizes = new ResizeObserver(look);
    const watch = () => {
      sizes.observe(box);
      for (const child of box.children) sizes.observe(child);
    };
    const added = new MutationObserver(() => {
      watch();
      look();
    });
    added.observe(box, { childList: true });
    watch();
    return () => {
      sizes.disconnect();
      added.disconnect();
    };
  }, [look]);

  return (
    <div className="relative min-h-0 flex flex-col">
      {/*
       * Also reachable with a keyboard: some sheets hold nothing but words. What the sheet holds stands right in it,
       * without a box between: Android's web view 124 did not tell of what was added below such a box.
       */}
      <div
        ref={scroller}
        onScroll={look}
        tabIndex={0}
        role="group"
        aria-labelledby={titleId}
        className="overflow-y-auto overscroll-contain min-h-0 scroll-pb-[44px] p-[16px] [@media(max-height:700px)]:pt-[8px] pb-[max(16px,var(--safe-bottom))] flex flex-col gap-[8px] [&>*]:shrink-0 focus-visible:outline focus-visible:outline-[3px] focus-visible:-outline-offset-2 focus-visible:outline-rose-600"
      >
        {children}
      </div>
      {more && (
        <div
          aria-hidden="true"
          data-testid="more-below"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[44px] flex items-end justify-center bg-gradient-to-t from-[#FAF9F6] from-40% to-transparent dark:from-[#14161D]"
        >
          <ChevronDown className="w-6 h-6 text-stone-700 dark:text-stone-300" />
        </div>
      )}
    </div>
  );
}

/**
 * A sheet: from the bottom on phones, where it covers the page and keeps the focus; beside the page on wide windows,
 * where the page stays usable.
 */
export function Sheet({ name, title, children }: { name: SheetName; title: string; children: ReactNode }) {
  const wideWindow = useWideLayout();
  const shortWindow = useShortLayout();
  // On a phone on its side a sheet from the bottom would leave nothing of the page to see.
  const wide = wideWindow || shortWindow;
  const t = useStrings();
  const ref = useRef<HTMLDivElement | null>(null);
  const close = () => closeSheet(name);
  // Only the sheet on top holds the focus. Escape is not the trap's business: it closes one thing at a time (back.ts).
  const isTop = useMobileStore((s) => s.sheets[s.sheets.length - 1]?.name === name);
  useFocusTrap(ref, isTop);
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        if (!opener?.isConnected) return;
        // Not when the focus has a new place by now, such as the search box that was opened right after.
        const at = document.activeElement;
        const under = at?.closest('[role="dialog"]');
        if (!at || at === document.body || under?.contains(opener)) opener.focus();
      });
    },
    [opener]
  );
  const titleId = `sheet-${name}-title`;
  const outside = useOutsidePress(close);
  return (
    <div
      {...(isTop ? {} : { inert: '' })}
      className={
        wide
          ? // a column of its own beside the screen: nothing is covered, and the page makes room
            `relative z-40 h-full shrink-0 ${isTop ? 'flex' : 'hidden'}`
          : // one shade, under the sheet on top, however many are open
            `absolute inset-0 z-40 flex flex-col justify-end ${isTop ? 'bg-black/50' : ''}`
      }
      style={{ paddingBottom: 'var(--kb, 0px)' }}
      {...outside}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal={!wide}
        aria-labelledby={titleId}
        data-sheet={name}
        tabIndex={-1}
        className={`flex flex-col bg-[#FAF9F6] dark:bg-[#14161D] shadow-2xl min-h-0 ${
          wide
            ? 'w-[360px] max-w-[50vw] h-full border-s border-stone-300 dark:border-white/15 pt-[var(--safe-top)] pe-[var(--safe-end)]'
            : 'max-h-[85%] rounded-t-3xl ps-[var(--safe-start)] pe-[var(--safe-end)]'
        }`}
      >
        <div className="flex items-center gap-[8px] ps-[16px] pe-[8px] py-[8px] [@media(max-height:700px)]:py-[4px] border-b border-stone-200 dark:border-white/10 shrink-0">
          <h2 id={titleId} className="flex-1 min-w-0 text-lg font-extrabold break-words">
            {title}
          </h2>
          <IconButton icon={X} label={t.close} onClick={close} />
        </div>
        <SheetBody titleId={titleId}>{children}</SheetBody>
      </div>
    </div>
  );
}
