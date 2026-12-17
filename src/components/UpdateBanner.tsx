import React, { useState } from 'react';
import { AppLanguage } from '../types/pdf';
import {
  applyServiceWorkerUpdate,
  useServiceWorkerUpdateReady,
} from '../services/serviceWorkerUpdate';

const TEXT = {
  ar: {
    message: 'نسخة جديدة من التطبيق جاهزة',
    blocked: 'احفظ تعديلاتك أولاً ثم حدّث',
    update: 'تحديث الآن',
    later: 'لاحقاً',
  },
  en: {
    message: 'A new version of the app is ready',
    blocked: 'Save your changes first, then update',
    update: 'Update now',
    later: 'Later',
  },
};

interface UpdateBannerProps {
  lang: AppLanguage;
  /** True while any open document has unsaved changes: updating reloads the page. */
  hasUnsavedChanges: boolean;
}

export const UpdateBanner: React.FC<UpdateBannerProps> = ({ lang, hasUnsavedChanges }) => {
  const ready = useServiceWorkerUpdateReady();
  const [dismissed, setDismissed] = useState(false);
  if (!ready || dismissed) return null;
  const tx = TEXT[lang];

  return (
    <div
      role="status"
      data-testid="update-banner"
      className="fixed bottom-16 inset-x-3 sm:inset-x-auto sm:start-4 z-[60] sm:max-w-sm rounded-2xl bg-slate-900 text-white shadow-2xl border border-slate-700 px-4 py-3 flex flex-col gap-2"
    >
      <span className="text-sm font-bold">{tx.message}</span>
      {hasUnsavedChanges && <span className="text-xs text-amber-300 font-bold">{tx.blocked}</span>}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={hasUnsavedChanges}
          onClick={applyServiceWorkerUpdate}
          className="px-3 py-1 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-extrabold transition"
        >
          {tx.update}
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="px-3 py-1 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold transition"
        >
          {tx.later}
        </button>
      </div>
    </div>
  );
};

export default UpdateBanner;
