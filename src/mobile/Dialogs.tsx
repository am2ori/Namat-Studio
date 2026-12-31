/** Questions that must be answered: confirmations, a password, the pages being prepared for the printer; and messages. */
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import type { DocumentSession } from '../hooks/useDocumentSession';
import { registerQuestionHandler, type Question } from '../platform/confirmHost';
import { useUiStore } from '../state/uiStore';
import { useLayer } from './back';
import { FIELD, FOCUS, PRIMARY, useOutsidePress } from './ui';
import { useStrings } from './strings';

function Dialog({
  title,
  onCancel,
  children,
  testId,
}: {
  title: string;
  onCancel: () => void;
  children: React.ReactNode;
  testId: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useFocusTrap(ref, true, onCancel);
  useLayer(true, testId, onCancel);
  const outside = useOutsidePress(onCancel);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-[12px] pb-[calc(max(12px,var(--safe-area-inset-bottom,env(safe-area-inset-bottom)))+var(--kb,0px))]"
      {...outside}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${testId}-title`}
        data-testid={testId}
        tabIndex={-1}
        className="w-full max-w-md max-h-full overflow-y-auto rounded-3xl bg-[#FAF9F6] dark:bg-[#14161D] p-[16px] flex flex-col gap-[12px] shadow-2xl"
      >
        <h2 id={`${testId}-title`} className="text-lg font-extrabold">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}

const SECOND = `w-full min-h-[52px] rounded-xl border-2 border-stone-300 dark:border-white/20 font-bold px-[16px] ${FOCUS}`;

export function ConfirmHost() {
  const lang = useUiStore((s) => s.lang);
  const [pending, setPending] = useState<(Question & { resolve: (id: string | null) => void }) | null>(null);
  useEffect(() => {
    registerQuestionHandler(
      (question) =>
        new Promise((resolve) => {
          setPending((earlier) => {
            earlier?.resolve(null);
            return { ...question, resolve };
          });
        })
    );
    return () => registerQuestionHandler(null);
  }, []);
  if (!pending) return null;
  const answer = (id: string | null) => {
    pending.resolve(id);
    setPending(null);
  };
  const choices = pending.choices ?? [
    { id: 'ok', label: lang === 'ar' ? 'تأكيد' : 'Confirm', tone: 'main' as const },
  ];
  return (
    <Dialog
      testId="confirm-dialog"
      title={pending.title ?? (lang === 'ar' ? 'تأكيد' : 'Confirm')}
      onCancel={() => answer(null)}
    >
      <p>{pending.message}</p>
      {choices.map((c) => (
        <button
          key={c.id}
          type="button"
          data-testid={`confirm-${c.id}`}
          onClick={() => answer(c.id)}
          className={c.tone === 'main' ? PRIMARY : `${SECOND} text-rose-700 dark:text-rose-300`}
        >
          {c.label}
        </button>
      ))}
      <button type="button" data-testid="confirm-cancel" onClick={() => answer(null)} className={SECOND}>
        {lang === 'ar' ? 'إلغاء' : 'Cancel'}
      </button>
    </Dialog>
  );
}

export function PasswordDialog({ session }: { session: DocumentSession }) {
  const lang = useUiStore((s) => s.lang);
  const [value, setValue] = useState('');
  const prompt = session.passwordPrompt;
  useEffect(() => setValue(''), [prompt]);
  if (!prompt) return null;
  const ar = lang === 'ar';
  return (
    <Dialog
      testId="password-modal"
      title={ar ? 'هذا الملف محمي بكلمة مرور' : 'This PDF has a password'}
      onCancel={session.cancelPasswordPrompt}
    >
      <p dir="auto" className="font-bold break-words">
        {prompt.fileName}
      </p>
      <form
        className="flex flex-col gap-[12px]"
        onSubmit={(e) => {
          e.preventDefault();
          if (value) session.submitPasswordPrompt(value);
        }}
      >
        <input
          autoFocus
          type="password"
          autoComplete="off"
          dir="ltr"
          data-testid="password-input"
          aria-label={ar ? 'كلمة المرور' : 'Password'}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className={FIELD}
        />
        {prompt.incorrect && (
          <p role="alert" data-testid="password-error" className="font-bold text-rose-700 dark:text-rose-300">
            {ar ? 'كلمة المرور غير صحيحة، حاول مرة أخرى.' : 'Incorrect password. Try again.'}
          </p>
        )}
        <button type="submit" data-testid="password-submit" disabled={!value} className={PRIMARY}>
          {ar ? 'فتح الملف' : 'Open'}
        </button>
        <button
          type="button"
          data-testid="password-cancel"
          onClick={session.cancelPasswordPrompt}
          className={SECOND}
        >
          {ar ? 'إلغاء' : 'Cancel'}
        </button>
      </form>
    </Dialog>
  );
}

export function PrintDialog() {
  const lang = useUiStore((s) => s.lang);
  const progress = useUiStore((s) => s.printProgress);
  if (!progress) return null;
  const { done, total, cancel } = progress;
  const title = lang === 'ar' ? 'تجهيز الصفحات للطباعة' : 'Preparing the pages for printing';
  return (
    <Dialog testId="print-progress" title={title} onCancel={cancel}>
      <progress className="w-full h-[8px] accent-rose-600" value={done} max={total} aria-label={title} />
      <p className="font-bold">
        {done} / {total}
      </p>
      <button type="button" onClick={cancel} className={SECOND}>
        {lang === 'ar' ? 'إلغاء' : 'Cancel'}
      </button>
    </Dialog>
  );
}

/** The message at the top of the window. Its region is always there, so that screen readers hear it. */
export function Toast() {
  useStrings();
  const message = useUiStore((s) => s.toastMessage);
  const tone = useUiStore((s) => s.toastTone);
  return (
    <div
      role={tone === 'problem' ? 'alert' : 'status'}
      className="pointer-events-none fixed inset-x-[12px] top-[calc(var(--safe-area-inset-top,env(safe-area-inset-top))+64px)] z-[60] flex justify-center"
    >
      {message && (
        <p
          data-testid="toast"
          data-tone={tone}
          className="max-w-md flex items-center gap-[8px] rounded-2xl bg-stone-900 text-white px-[16px] py-[10px] font-bold shadow-2xl"
        >
          {tone === 'problem' ? (
            <AlertTriangle aria-hidden="true" className="w-5 h-5 shrink-0 text-amber-300" />
          ) : (
            <CheckCircle2 aria-hidden="true" className="w-5 h-5 shrink-0 text-emerald-300" />
          )}
          <span className="min-w-0 break-words">{message}</span>
        </p>
      )}
    </div>
  );
}
