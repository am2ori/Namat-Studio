import { AlertTriangle, CheckCircle2, FileUp } from 'lucide-react';
import { useUiStore } from '../state/uiStore';

/** The short message pill at the bottom of the window. */
export function ToastHost() {
  const message = useUiStore((s) => s.toastMessage);
  const tone = useUiStore((s) => s.toastTone);
  if (!message) return null;
  return (
    <div
      role={tone === 'problem' ? 'alert' : 'status'}
      data-testid="toast"
      data-tone={tone}
      className="fixed bottom-14 left-1/2 -translate-x-1/2 z-[130] flex items-center gap-2 px-4 py-2 rounded-2xl bg-slate-900/95 dark:bg-white text-white dark:text-slate-900 font-bold text-xs sm:text-sm shadow-2xl border border-slate-700 w-max max-w-[92vw]"
    >
      {tone === 'problem' ? (
        <AlertTriangle className="w-4 h-4 text-amber-400 dark:text-amber-600 shrink-0" />
      ) : (
        <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
      )}
      <span>{message}</span>
    </div>
  );
}

/** The full-window hint shown while files are dragged over the app. */
export function DropOverlay() {
  const isDragging = useUiStore((s) => s.isDraggingFileOver);
  const lang = useUiStore((s) => s.lang);
  if (!isDragging) return null;
  return (
    <div
      data-testid="drop-overlay"
      className="fixed inset-0 z-50 bg-blue-600/80 backdrop-blur-sm flex flex-col items-center justify-center text-white p-6 pointer-events-none"
    >
      <FileUp className="w-16 h-16 mb-4 animate-bounce" />
      <h2 className="text-xl sm:text-3xl font-extrabold text-center">
        {lang === 'ar'
          ? 'أفلت ملف أو عدة ملفات PDF هنا لفتحها في تبويبات'
          : 'Drop one or more PDF files here to open in tabs'}
      </h2>
    </div>
  );
}
