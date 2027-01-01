import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, X } from 'lucide-react';
import type { AppLanguage } from '../types/pdf';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface PasswordModalProps {
  isOpen: boolean;
  fileName: string;
  /** True after a previous password attempt failed. */
  incorrect: boolean;
  /** The file is to be added to the open one, not opened. */
  joins: boolean;
  lang: AppLanguage;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}

/** Bilingual password prompt for opening encrypted PDFs (Phase 4.6). Passwords stay strictly in RAM. */
export function PasswordModal({
  isOpen,
  fileName,
  incorrect,
  joins,
  lang,
  onSubmit,
  onCancel,
}: PasswordModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [value, setValue] = useState('');
  const [visible, setVisible] = useState(false);

  useFocusTrap(dialogRef, isOpen, onCancel);

  useEffect(() => {
    if (isOpen) {
      setValue('');
      setVisible(false);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen, fileName, incorrect]);

  if (!isOpen) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!value) return;
    onSubmit(value);
  };

  return (
    <div
      onClick={onCancel}
      className="fixed inset-0 z-[92] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="password-modal-title"
        data-testid="password-modal"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#14161D] border border-stone-200 dark:border-white/10 shadow-2xl overflow-hidden focus:outline-none"
      >
        <div className="flex items-center justify-between px-5 py-4 bg-[#FAF9F6] dark:bg-[#111318] border-b border-stone-200 dark:border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#E11D48] text-white flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="password-modal-title"
                className="font-extrabold text-sm sm:text-base text-[#111216] dark:text-white"
              >
                {lang === 'ar' ? 'هذا الملف محمي بكلمة مرور' : 'Password-Protected PDF'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{fileName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {joins
              ? lang === 'ar'
                ? 'أدخل كلمة مرور هذا الملف لتُضاف صفحاته إلى الملف المفتوح. لا تُحفظ كلمة المرور على جهازك.'
                : 'Enter the password of this file to add its pages to the open one. It is never stored on this device.'
              : lang === 'ar'
                ? 'أدخل كلمة المرور لفتح المستند. لا تُحفظ كلمة المرور على جهازك. حفظ الملف يُبقيها عليه، أما النسخ الأخرى منه فتخرج بلا كلمة مرور.'
                : 'Enter the password to open this document. It is never stored on this device. Saving the file keeps its password; other copies of it come without one.'}
          </p>

          <div className="relative">
            <input
              ref={inputRef}
              type={visible ? 'text' : 'password'}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              data-testid="password-input"
              autoComplete="off"
              aria-label={lang === 'ar' ? 'كلمة المرور' : 'Password'}
              placeholder={lang === 'ar' ? 'أدخل كلمة المرور...' : 'Enter password...'}
              className="w-full pe-10 ps-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-white/15 bg-[#FAF9F6] dark:bg-[#0B0C0F] text-sm font-bold text-[#111216] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E11D48]"
            />
            <button
              type="button"
              onClick={() => setVisible((v) => !v)}
              aria-label={
                visible
                  ? lang === 'ar'
                    ? 'إخفاء كلمة المرور'
                    : 'Hide password'
                  : lang === 'ar'
                    ? 'إظهار كلمة المرور'
                    : 'Show password'
              }
              className="absolute end-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {incorrect && (
            <p
              data-testid="password-error"
              role="alert"
              className="text-xs font-extrabold text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl px-3 py-2"
            >
              {lang === 'ar'
                ? 'كلمة المرور غير صحيحة، حاول مرة أخرى.'
                : 'Incorrect password. Please try again.'}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              data-testid="password-cancel"
              onClick={onCancel}
              className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-white/5 dark:hover:bg-white/10 text-[#111216] dark:text-slate-200 font-bold text-xs transition"
            >
              {lang === 'ar' ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              data-testid="password-submit"
              disabled={!value}
              className="px-5 py-2 rounded-xl bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-45 text-white font-extrabold text-xs shadow-sm transition"
            >
              {joins
                ? lang === 'ar'
                  ? 'دمج الملف'
                  : 'Merge file'
                : lang === 'ar'
                  ? 'فتح الملف'
                  : 'Unlock PDF'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default PasswordModal;
