import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useUiStore } from '../state/uiStore';

/** The short message at the bottom of the screen ("Saved ✓", "Item deleted"...). */
export const ToastPill: React.FC = () => {
  const message = useUiStore((s) => s.toastMessage);
  if (!message) return null;
  return (
    <div className="fixed bottom-14 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2 rounded-2xl bg-slate-900/95 dark:bg-white text-white dark:text-slate-900 font-bold text-xs sm:text-sm shadow-2xl border border-slate-700 whitespace-nowrap">
      <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
      <span>{message}</span>
    </div>
  );
};

export default ToastPill;
