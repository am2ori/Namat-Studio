import { useRef } from 'react';
import { Printer } from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useUiStore } from '../state/uiStore';

/** Shown while the pages of a document are prepared for the printer: a long one takes a while. */
export default function PrintProgressDialog({ isOpen }: { isOpen: boolean }) {
  const lang = useUiStore((s) => s.lang);
  const progress = useUiStore((s) => s.printProgress);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, isOpen, () => progress?.cancel());

  if (!progress) return null;
  const { done, total, cancel } = progress;
  const title = lang === 'ar' ? 'تجهيز الصفحات للطباعة' : 'Preparing the pages for printing';

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="print-progress-title"
        data-testid="print-progress"
        className="w-full max-w-sm p-5 space-y-4 rounded-2xl bg-white dark:bg-[#14161D] border border-stone-200 dark:border-white/10 shadow-2xl"
      >
        <h3
          id="print-progress-title"
          className="flex items-center gap-2 font-black text-base text-slate-900 dark:text-white"
        >
          <Printer className="w-5 h-5 text-[#E11D48]" />
          {title}
        </h3>
        <progress className="w-full h-2 accent-[#E11D48]" value={done} max={total} aria-label={title} />
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
            {lang === 'ar' ? `${done} من ${total}` : `${done} of ${total}`}
          </span>
          <button
            type="button"
            onClick={cancel}
            className="px-4 py-2 rounded-xl text-xs font-extrabold border border-stone-300 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-stone-100 dark:hover:bg-white/10 transition"
          >
            {lang === 'ar' ? 'إلغاء' : 'Cancel'}
          </button>
        </div>
      </div>
    </div>
  );
}
