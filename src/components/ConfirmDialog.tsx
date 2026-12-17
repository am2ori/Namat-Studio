import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { registerConfirmHandler } from '../platform/confirmHost';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useUiStore } from '../state/uiStore';

interface PendingConfirm {
  message: string;
  resolve: (value: boolean) => void;
}

/** Global styled confirmation dialog replacing `window.confirm` (Phase 4.3 & 4.5). */
export function ConfirmDialogHost() {
  const lang = useUiStore((s) => s.lang);
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    registerConfirmHandler(
      (message) =>
        new Promise<boolean>((resolve) => {
          setPending({ message, resolve });
        })
    );
    return () => registerConfirmHandler(null);
  }, []);

  const answer = useCallback(
    (value: boolean) => {
      if (!pending) return;
      pending.resolve(value);
      setPending(null);
    },
    [pending]
  );

  useFocusTrap(dialogRef, pending !== null, () => answer(false));

  if (!pending) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={() => answer(false)}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-message"
        data-testid="confirm-dialog"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#14161D] border border-stone-200 dark:border-white/10 shadow-2xl p-5 space-y-4 focus:outline-none"
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1 min-w-0">
            <h3 id="confirm-dialog-title" className="font-extrabold text-base text-[#111216] dark:text-white">
              {lang === 'ar' ? 'تأكيد الإجراء' : 'Confirm Action'}
            </h3>
            <p
              id="confirm-dialog-message"
              className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed"
            >
              {pending.message}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            data-testid="confirm-cancel"
            onClick={() => answer(false)}
            className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-white/5 dark:hover:bg-white/10 text-[#111216] dark:text-slate-200 font-bold text-xs transition"
          >
            {lang === 'ar' ? 'إلغاء' : 'Cancel'}
          </button>
          <button
            type="button"
            data-testid="confirm-ok"
            onClick={() => answer(true)}
            className="px-4 py-2 rounded-xl bg-[#E11D48] hover:bg-[#BE123C] text-white font-extrabold text-xs shadow-sm transition"
          >
            {lang === 'ar' ? 'تأكيد' : 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}
