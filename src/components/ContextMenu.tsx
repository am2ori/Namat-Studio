import { useEffect, useRef, type ReactNode } from 'react';

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onSelect: () => void;
}

export interface ContextMenuState {
  x: number;
  y: number;
  items: ContextMenuItem[];
}

interface ContextMenuProps {
  menu: ContextMenuState | null;
  onClose: () => void;
}

/** Floating desktop right-click menu with viewport-edge clamping and Escape/outside-click dismiss. */
export function ContextMenu({ menu, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menu) return;
    const handlePointer = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    const handleScroll = () => onClose();
    window.addEventListener('mousedown', handlePointer, true);
    window.addEventListener('keydown', handleKey, true);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      window.removeEventListener('mousedown', handlePointer, true);
      window.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [menu, onClose]);

  if (!menu || menu.items.length === 0) return null;

  const menuWidth = 230;
  const approxHeight = menu.items.length * 36 + 16;
  const left = Math.max(8, Math.min(menu.x, window.innerWidth - menuWidth - 8));
  const top = Math.max(8, Math.min(menu.y, window.innerHeight - approxHeight - 8));

  return (
    <div
      ref={ref}
      role="menu"
      data-testid="custom-context-menu"
      style={{ left: `${left}px`, top: `${top}px`, minWidth: `${menuWidth}px` }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[85] rounded-xl bg-white dark:bg-[#14161D] border border-stone-200 dark:border-white/10 shadow-2xl py-1.5 text-xs text-[#111216] dark:text-slate-100 select-none"
    >
      {menu.items.map((item) => (
        <div key={item.id}>
          {item.dividerBefore && <div className="my-1 border-t border-stone-200 dark:border-white/10" />}
          <button
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
            className={`w-full px-3 py-1.5 text-start flex items-center justify-between gap-3 font-bold transition disabled:opacity-40 disabled:pointer-events-none ${
              item.danger
                ? 'text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                : 'hover:bg-stone-100 dark:hover:bg-white/10'
            }`}
          >
            <span className="flex items-center gap-2 whitespace-nowrap">
              {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
              <span>{item.label}</span>
            </span>
            {item.shortcut && <span className="text-[10px] font-mono text-slate-400">{item.shortcut}</span>}
          </button>
        </div>
      ))}
    </div>
  );
}
