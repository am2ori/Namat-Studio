import { RotateCcw } from 'lucide-react';
import { getTranslations } from '../i18n/translations';
import { AppLanguage } from '../types/pdf';

interface FormFieldsBannerProps {
  lang: AppLanguage;
  /** Interactive fields in the whole document. */
  fieldCount: number;
  /** Interactive fields on the page being viewed. */
  currentPageFieldCount: number;
  highlightFields: boolean;
  onToggleHighlight: () => void;
  /** Clearing is hidden while the document is locked to view-only. */
  canClear: boolean;
  onClearAll: () => void;
}

/** Strip shown for documents that contain an AcroForm: field count, highlight toggle, clear all. */
export function FormFieldsBanner({
  lang,
  fieldCount,
  currentPageFieldCount,
  highlightFields,
  onToggleHighlight,
  canClear,
  onClearAll,
}: FormFieldsBannerProps) {
  const t = getTranslations(lang);

  return (
    <div className="bg-indigo-50 dark:bg-indigo-950/80 border-b border-indigo-200 dark:border-indigo-800 px-3 py-1 flex items-center justify-between gap-2 text-xs font-extrabold text-indigo-900 dark:text-indigo-200 z-20 shrink-0 overflow-x-auto no-scrollbar">
      <div className="flex items-center gap-2 whitespace-nowrap">
        <span className="px-2 py-0.5 rounded-lg bg-indigo-600 text-white text-[11px]">
          {t.interactiveFormBadge} ({fieldCount})
        </span>
        <span>
          {currentPageFieldCount > 0
            ? `${t.interactiveFormHint} (${currentPageFieldCount})`
            : t.interactiveFormHint}
        </span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onToggleHighlight}
          className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold border whitespace-nowrap transition ${
            highlightFields
              ? 'bg-blue-600 text-white border-blue-600'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
          }`}
        >
          {highlightFields ? t.highlightFieldsOn : t.highlightFieldsOff}
        </button>

        {canClear && (
          <button
            type="button"
            onClick={onClearAll}
            className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-red-50 text-red-600 border border-slate-300 dark:border-slate-700 text-[11px] font-bold whitespace-nowrap transition"
          >
            <RotateCcw className="w-3 h-3" />
            <span>{t.clearFields}</span>
          </button>
        )}
      </div>
    </div>
  );
}
