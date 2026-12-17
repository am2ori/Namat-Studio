import React from 'react';
import { Plus, X } from 'lucide-react';
import { chooseFiles, closeTab, switchToTab } from '../actions/documents';
import { getTranslations } from '../i18n/translations';
import { unsavedTabIds } from '../services/dirtyState';
import { useDocStore } from '../state/documentStore';
import { useUiStore } from '../state/uiStore';

/** One tab per open document, with an unsaved-changes dot, annotation count and a close button. */
export const DocumentTabsBar: React.FC = () => {
  const lang = useUiStore((s) => s.lang);
  const docs = useDocStore((s) => s.tabs);
  const activeDocId = useDocStore((s) => s.activeId);
  /** Tabs whose content differs from what was last saved: they get a dot. */
  const unsaved = useDocStore((s) => unsavedTabIds(s.tabs));
  const t = getTranslations(lang);
  if (docs.length === 0) return null;

  return (
    <div className="bg-slate-200/90 dark:bg-slate-950 border-b border-slate-300/80 dark:border-slate-800 px-2 pt-1 flex items-center gap-1 overflow-x-auto no-scrollbar z-30 shrink-0">
      {docs.map((doc) => {
        const isActive = doc.id === activeDocId;
        const modCount = doc.annotations.length;
        return (
          <div
            key={doc.id}
            onClick={() => void switchToTab(doc.id)}
            className={`group flex items-center gap-1.5 px-3 py-1 rounded-t-lg text-xs font-extrabold cursor-pointer transition border-t border-x max-w-[210px] shrink-0 whitespace-nowrap ${
              isActive
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 border-slate-300 dark:border-slate-800 shadow-sm'
                : 'bg-slate-100/70 dark:bg-slate-900/40 text-slate-600 dark:text-slate-400 border-transparent hover:bg-white/60 dark:hover:bg-slate-800/60'
            }`}
          >
            <img src="/icon.svg" alt="" className="w-3.5 h-3.5 rounded-sm shrink-0" />
            <span className="truncate">{doc.fileName}</span>
            {unsaved.has(doc.id) && (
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
              <span className="px-1.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 text-[10px]">
                {modCount}
              </span>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void closeTab(doc.id);
              }}
              className="p-0.5 rounded hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-950 text-slate-400 transition ms-auto"
              title={t.closeCurrentTab}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        );
      })}

      <button
        type="button"
        onClick={() => void chooseFiles()}
        className="flex items-center gap-1 px-2 py-1 mb-0.5 rounded-lg bg-blue-600/10 hover:bg-blue-600/20 text-blue-700 dark:text-blue-300 text-[11px] font-extrabold whitespace-nowrap transition shrink-0"
        title={t.openInNewTab}
      >
        <Plus className="w-3.5 h-3.5" />
        <span>{t.openInNewTab}</span>
      </button>
    </div>
  );
};

export default DocumentTabsBar;
