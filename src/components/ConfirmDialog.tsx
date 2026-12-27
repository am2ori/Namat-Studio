import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { registerQuestionHandler, type Choice, type Question } from '../platform/confirmHost';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useUiStore } from '../state/uiStore';

interface PendingQuestion extends Question {
  resolve: (choice: string | null) => void;
}

const CHOICE_STYLE: Record<Choice['tone'], string> = {
  main: 'bg-[#E11D48] hover:bg-[#BE123C] text-white shadow-sm',
  danger:
    'bg-white dark:bg-transparent border border-rose-300 dark:border-rose-400/40 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40',
};

/** Global styled dialog for questions, replacing `window.confirm` (Phase 4.3 & 4.5). */
export function ConfirmDialogHost() {
  const lang = useUiStore((s) => s.lang);
  const [pending, setPending] = useState<PendingQuestion | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    registerQuestionHandler(
      (question) =>
        new Promise((resolve) => {
          setPending((earlier) => {
            earlier?.resolve(null); // a newer question replaces one that is still open
            return { ...question, resolve };
          });
        })
    );
    return () => registerQuestionHandler(null);
  }, []);

  const answer = useCallback(
    (choice: string | null) => {
      if (!pending) return;
      pending.resolve(choice);
      setPending(null);
    },
    [pending]
  );

  useFocusTrap(dialogRef, pending !== null, () => answer(null));

  if (!pending) return null;

  const choices: Choice[] = pending.choices ?? [
    { id: 'ok', label: lang === 'ar' ? 'تأكيد' : 'Confirm', tone: 'main' },
  ];

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={() => answer(null)}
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
              {pending.title ?? (lang === 'ar' ? 'تأكيد الإجراء' : 'Confirm Action')}
            </h3>
            <p
              id="confirm-dialog-message"
              className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed"
            >
              {pending.message}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button
            type="button"
            data-testid="confirm-cancel"
            onClick={() => answer(null)}
            className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-white/5 dark:hover:bg-white/10 text-[#111216] dark:text-slate-200 font-bold text-xs transition"
          >
            {lang === 'ar' ? 'إلغاء' : 'Cancel'}
          </button>
          {choices.map((choice) => (
            <button
              key={choice.id}
              type="button"
              data-testid={`confirm-${choice.id}`}
              onClick={() => answer(choice.id)}
              className={`px-4 py-2 rounded-xl font-extrabold text-xs transition ${CHOICE_STYLE[choice.tone]}`}
            >
              {choice.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
