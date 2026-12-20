import React from 'react';
import { AppLanguage } from '../types/pdf';
import { desktopUpdateActions, useDesktopUpdateStore } from '../state/desktopUpdateStore';

const TEXT = {
  ar: {
    available: (v: string) => `الإصدار ${v} جاهز للتثبيت`,
    blocked: 'احفظ تعديلاتك أولاً ثم حدّث: التطبيق سيُعاد تشغيله',
    update: 'حدّث الآن',
    later: 'لاحقاً',
    installing: 'جارٍ تنزيل التحديث وتثبيته…',
    error: 'تعذّر التحديث',
    retry: 'حاول مرة أخرى',
  },
  en: {
    available: (v: string) => `Version ${v} is ready to install`,
    blocked: 'Save your changes first, then update: the app will restart',
    update: 'Update now',
    later: 'Later',
    installing: 'Downloading and installing the update…',
    error: 'The update failed',
    retry: 'Try again',
  },
};

interface DesktopUpdateBannerProps {
  lang: AppLanguage;
  /** True while any open document has unsaved changes: installing restarts the app. */
  hasUnsavedChanges: boolean;
}

/** Offers the native desktop app's self-update. Nothing is shown on the web or in builds without an updater. */
export const DesktopUpdateBanner: React.FC<DesktopUpdateBannerProps> = ({ lang, hasUnsavedChanges }) => {
  const status = useDesktopUpdateStore((s) => s.status);
  const info = useDesktopUpdateStore((s) => s.info);
  const percent = useDesktopUpdateStore((s) => s.percent);
  const error = useDesktopUpdateStore((s) => s.error);
  const dismissed = useDesktopUpdateStore((s) => s.bannerDismissed);
  const failedInstall = useDesktopUpdateStore((s) => s.installFailed);
  const tx = TEXT[lang];

  const installing = status === 'installing';
  const visible = installing || (!dismissed && (failedInstall || status === 'available'));
  if (!visible) return null;

  return (
    <div
      role="status"
      data-testid="desktop-update-banner"
      className="fixed bottom-16 inset-x-3 sm:inset-x-auto sm:start-4 z-[60] sm:max-w-sm rounded-2xl bg-slate-900 text-white shadow-2xl border border-slate-700 px-4 py-3 flex flex-col gap-2"
    >
      {installing ? (
        <>
          <span className="text-sm font-bold">{tx.installing}</span>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent ?? undefined}
            className="h-2 rounded-full bg-white/15 overflow-hidden"
          >
            <div
              className={`h-full bg-blue-500 transition-all ${percent === null ? 'w-1/3 animate-pulse' : ''}`}
              style={percent === null ? undefined : { width: `${percent}%` }}
            />
          </div>
        </>
      ) : (
        <>
          <span className="text-sm font-bold">
            {failedInstall ? tx.error : tx.available(info?.version ?? '')}
          </span>
          {failedInstall && error && (
            <span className="text-xs text-rose-300 font-medium break-words" dir="ltr">
              {error}
            </span>
          )}
          {hasUnsavedChanges && <span className="text-xs text-amber-300 font-bold">{tx.blocked}</span>}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={hasUnsavedChanges}
              onClick={() => {
                // After a failed install the status is 'error': ask the server again so the update is announced anew.
                void (failedInstall
                  ? desktopUpdateActions.check().then(() => desktopUpdateActions.install())
                  : desktopUpdateActions.install());
              }}
              className="px-3 py-1 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-extrabold transition"
            >
              {failedInstall ? tx.retry : tx.update}
            </button>
            <button
              type="button"
              onClick={desktopUpdateActions.dismissBanner}
              className="px-3 py-1 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold transition"
            >
              {tx.later}
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default DesktopUpdateBanner;
