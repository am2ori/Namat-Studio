import React, { useEffect, useRef } from 'react';
import { Plus, X } from 'lucide-react';
import { getTranslations } from '../i18n/translations';
import { AppLanguage, OpenPdfDocumentTab } from '../types/pdf';
import { scrollSideways } from '../services/scrollSideways';

interface DocumentTabsBarProps {
  lang: AppLanguage;
  docs: OpenPdfDocumentTab[];
  activeDocId: string;
  /** Tabs whose content differs from what was last saved: they get a dot. */
  unsavedTabIds: ReadonlySet<string>;
  /** The start page is on the screen instead of the active document. */
  isHomeShown?: boolean;
  onSwitch: (tabId: string) => void;
  onClose: (tabId: string) => void;
  onOpenNew: () => void;
  onTabContextMenu?: (event: React.MouseEvent, tabId: string) => void;
}

/** One tab per open document, with an unsaved-changes dot, annotation count and a close button. */
export const DocumentTabsBar: React.FC<DocumentTabsBarProps> = ({
  lang,
  docs,
  activeDocId,
  unsavedTabIds,
  isHomeShown = false,
  onSwitch,
  onClose,
  onOpenNew,
  onTabContextMenu,
}) => {
  const t = getTranslations(lang);
  const rowRef = useRef<HTMLDivElement>(null);
  // With many files open, the one on the screen can have its tab out of sight.
  useEffect(() => {
    rowRef.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeDocId, docs.length, isHomeShown]);
  if (docs.length === 0) return null;

  return (
    <div
      ref={rowRef}
      onWheel={scrollSideways}
      className="bg-stone-200/80 dark:bg-[#0B0C0F] border-b border-stone-300/80 dark:border-white/10 px-2 pt-1 flex items-center gap-1 overflow-x-auto no-scrollbar z-30 shrink-0 select-none cursor-default"
    >
      <div
        role="group"
        aria-label={lang === 'ar' ? 'المستندات المفتوحة' : 'Open documents'}
        className="flex items-center gap-1"
      >
        {docs.map((doc) => {
          const isActive = doc.id === activeDocId && !isHomeShown;
          const modCount = doc.annotations.length;
          return (
            <div
              key={doc.id}
              data-testid={`doc-tab-${doc.id}`}
              data-active={isActive || undefined}
              onAuxClick={(e) => {
                if (e.button === 1) onClose(doc.id); // the middle button, as in a browser
              }}
              onContextMenu={(e) => {
                if (!onTabContextMenu) return;
                e.preventDefault();
                onTabContextMenu(e, doc.id);
              }}
              className={`group flex items-center gap-1 ps-2.5 pe-1.5 py-1 rounded-t-lg text-xs font-extrabold transition border-t border-x max-w-[220px] shrink-0 whitespace-nowrap ${
                isActive
                  ? 'bg-white dark:bg-[#14161D] text-[#E11D48] dark:text-rose-400 border-stone-300 dark:border-white/10 shadow-sm'
                  : 'bg-[#FAF9F6]/75 dark:bg-[#14161D]/45 text-slate-600 dark:text-slate-400 border-transparent hover:bg-white/70 dark:hover:bg-white/5'
              }`}
            >
              <button
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSwitch(doc.id)}
                className="flex items-center gap-1.5 min-w-0 flex-1 text-start focus:outline-none focus-visible:underline"
              >
                <img src="/icon.svg" alt="" className="w-3.5 h-3.5 rounded-sm shrink-0" />
                <span className="truncate">{doc.fileName}</span>
                {unsavedTabIds.has(doc.id) && (
                  <span
                    data-testid="unsaved-dot"
                    role="img"
                    aria-label={lang === 'ar' ? 'تعديلات غير محفوظة' : 'Unsaved changes'}
                    title={lang === 'ar' ? 'تعديلات غير محفوظة' : 'Unsaved changes'}
                    className="text-amber-500 leading-none"
                  >
                    ●
                  </span>
                )}
                {modCount > 0 && (
                  <span className="px-1.5 rounded-full bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-[10px]">
                    {modCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={() => onClose(doc.id)}
                className="p-0.5 rounded hover:bg-rose-100 hover:text-rose-700 dark:hover:bg-rose-950 text-slate-400 transition shrink-0"
                title={t.closeCurrentTab}
                aria-label={t.closeCurrentTab}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onOpenNew}
        className="flex items-center gap-1 px-2 py-1 mb-0.5 rounded-lg bg-rose-600/10 hover:bg-rose-600/20 text-rose-800 dark:text-rose-300 text-[11px] font-extrabold whitespace-nowrap transition shrink-0"
        title={t.openInNewTab}
      >
        <Plus className="w-3.5 h-3.5" />
        <span>{t.openInNewTab}</span>
      </button>
    </div>
  );
};

export default DocumentTabsBar;
