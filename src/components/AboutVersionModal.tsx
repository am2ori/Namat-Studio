import React, { useRef } from 'react';
import {
  X,
  Globe,
  ShieldCheck,
  CheckCircle2,
  Sparkles,
  ExternalLink,
  Award,
  ChevronDown,
} from 'lucide-react';
import { AppLanguage } from '../types/pdf';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { desktopUpdateActions, useDesktopUpdateStore } from '../state/desktopUpdateStore';
import { useServiceWorkerUpdateReady } from '../services/serviceWorkerUpdate';
import { UpdateProgressBar } from './UpdateProgressBar';
import { versionStanding } from '../services/versionStanding';
import {
  getAppName,
  APP_VERSION,
  BUILD_DATE,
  APP_AUTHOR,
  APP_WEBSITE,
  APP_WEBSITE_LABEL,
  CHANGELOG,
} from '../version';

interface AboutVersionModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** True while any open document has unsaved changes: installing an update restarts the app. */
  hasUnsavedChanges: boolean;
  lang: AppLanguage;
}

const UPDATE_TEXT = {
  ar: {
    title: 'التحديثات',
    check: 'ابحث عن تحديث',
    checking: 'جارٍ البحث عن تحديث…',
    upToDate: 'أنت على أحدث إصدار',
    idle: 'لم يُبحث عن تحديث في هذه الجلسة',
    available: (v: string) => `الإصدار ${v} جاهز للتثبيت`,
    update: 'حدّث الآن',
    restarts: `أنت الآن على v${APP_VERSION}. سيُغلق التطبيق ويُفتح من جديد.`,
    blocked: 'احفظ تعديلاتك أولاً ثم حدّث: التطبيق سيُعاد تشغيله',
    installFailed: 'تعذّر التحديث',
    retry: 'حاول مرة أخرى',
    installing: 'جارٍ تنزيل التحديث وتثبيته…',
    error: 'تعذّر البحث عن تحديث',
    auto: 'ابحث عن التحديثات تلقائياً عند التشغيل (مرة في اليوم)',
    privacy: 'يتصل التطبيق بخادم التحديثات ليعرف رقم أحدث إصدار فقط، ولا يُرسل ملفاتك ولا محتواها.',
  },
  en: {
    title: 'Updates',
    check: 'Check for updates',
    checking: 'Checking for updates…',
    upToDate: 'You have the latest version',
    idle: 'No update check yet in this session',
    available: (v: string) => `Version ${v} is ready to install`,
    update: 'Update now',
    restarts: `You are on v${APP_VERSION} now. The app will close and open again.`,
    blocked: 'Save your changes first, then update: the app will restart',
    installFailed: 'The update failed',
    retry: 'Try again',
    installing: 'Downloading and installing the update…',
    error: 'Could not check for updates',
    auto: 'Check for updates automatically on start (once a day)',
    privacy:
      'The app contacts the update server only to learn the newest version number. Your files and their content are never sent.',
  },
};

/**
 * Says "latest" only when the update server just confirmed it; otherwise it only names the version. A newer version of
 * the desktop app is not repeated here: the updates section above offers it.
 */
const VersionStatus: React.FC<{ lang: AppLanguage }> = ({ lang }) => {
  const status = useDesktopUpdateStore((s) => s.status);
  const newerVersion = useDesktopUpdateStore((s) => s.info?.version);
  const webUpdateReady = useServiceWorkerUpdateReady();
  const standing = versionStanding({ status, newerVersion, webUpdateReady });
  const ar = lang === 'ar';

  if (newerVersion) return null;
  if (standing === 'outdated') {
    return (
      <div
        data-testid="about-version-status"
        data-standing={standing}
        className="flex items-center justify-between px-4 py-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/70 text-xs font-extrabold text-amber-900 dark:text-amber-200"
      >
        <span>
          {ar
            ? `يتوفر إصدار أحدث وأنت على v${APP_VERSION}`
            : `A newer version is available; you are on v${APP_VERSION}`}
        </span>
      </div>
    );
  }

  const confirmed = standing === 'latest';
  return (
    <div
      data-testid="about-version-status"
      data-standing={standing}
      className={`flex items-center justify-between px-4 py-3 rounded-2xl border text-xs font-extrabold ${
        confirmed
          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
          : 'bg-stone-50 dark:bg-white/5 border-stone-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
      }`}
    >
      <span className="flex items-center gap-2">
        {confirmed && <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />}
        {confirmed
          ? ar
            ? 'أنت تستخدم أحدث إصدار مستقر'
            : 'You are running the latest stable release'
          : ar
            ? 'الإصدار الحالي'
            : 'Installed version'}
      </span>
      <span
        className={`font-mono text-[11px] px-2 py-0.5 rounded text-white ${confirmed ? 'bg-emerald-700' : 'bg-slate-700'}`}
      >
        v{APP_VERSION}
      </span>
    </div>
  );
};

/** Desktop app only: looks for an update and installs it, all in this one place. */
const UpdatesSection: React.FC<{ lang: AppLanguage; hasUnsavedChanges: boolean }> = ({
  lang,
  hasUnsavedChanges,
}) => {
  const status = useDesktopUpdateStore((s) => s.status);
  const info = useDesktopUpdateStore((s) => s.info);
  const percent = useDesktopUpdateStore((s) => s.percent);
  const error = useDesktopUpdateStore((s) => s.error);
  const installFailed = useDesktopUpdateStore((s) => s.installFailed);
  const autoCheck = useDesktopUpdateStore((s) => s.autoCheck);
  if (status === 'unavailable') return null;
  const tx = UPDATE_TEXT[lang];
  const offered = status === 'available' || installFailed;

  const line =
    status === 'checking'
      ? tx.checking
      : status === 'installing'
        ? tx.installing
        : status === 'uptodate'
          ? tx.upToDate
          : status === 'available' && info
            ? tx.available(info.version)
            : status === 'error'
              ? installFailed
                ? tx.installFailed
                : tx.error
              : tx.idle;

  return (
    <div
      data-testid="about-updates"
      className="p-4 rounded-2xl border border-stone-200 dark:border-white/10 space-y-3"
    >
      <h4 className="text-xs font-extrabold text-slate-600 dark:text-slate-400 uppercase">{tx.title}</h4>
      <p role="status" className="text-sm font-bold text-slate-800 dark:text-slate-200">
        {line}
      </p>
      {status === 'error' && error && (
        <p dir="ltr" className="text-xs text-rose-700 dark:text-rose-300 break-words">
          {error}
        </p>
      )}
      {offered && (
        <p
          className={`text-xs font-bold ${hasUnsavedChanges ? 'text-amber-800 dark:text-amber-300' : 'text-slate-600 dark:text-slate-400'}`}
        >
          {hasUnsavedChanges ? tx.blocked : tx.restarts}
        </p>
      )}
      {status === 'installing' ? (
        <UpdateProgressBar
          percent={percent}
          label={tx.installing}
          trackClassName="bg-stone-200 dark:bg-white/15"
        />
      ) : offered ? (
        <button
          type="button"
          disabled={hasUnsavedChanges}
          onClick={() =>
            void (installFailed ? desktopUpdateActions.retryInstall() : desktopUpdateActions.install())
          }
          className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-40 disabled:cursor-not-allowed text-sm font-extrabold transition"
        >
          {installFailed ? tx.retry : tx.update}
        </button>
      ) : (
        <button
          type="button"
          disabled={status === 'checking'}
          onClick={() => void desktopUpdateActions.check()}
          className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-700 dark:bg-white/10 dark:hover:bg-white/20 text-white disabled:opacity-40 text-xs font-extrabold transition"
        >
          {tx.check}
        </button>
      )}
      <label className="flex items-start gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
        <input
          type="checkbox"
          checked={autoCheck}
          onChange={(e) => desktopUpdateActions.setAutoCheck(e.target.checked)}
          className="mt-0.5"
        />
        <span>{tx.auto}</span>
      </label>
      <p className="text-[11px] text-slate-600 dark:text-slate-400">{tx.privacy}</p>
    </div>
  );
};

export const AboutVersionModal: React.FC<AboutVersionModalProps> = ({
  isOpen,
  onClose,
  hasUnsavedChanges,
  lang,
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, isOpen, onClose);

  if (!isOpen) return null;

  const appName = getAppName(lang);
  const formattedBuildDate = new Date(BUILD_DATE).toLocaleDateString(lang === 'ar' ? 'ar-SA' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-modal-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-[#14161D] rounded-t-3xl sm:rounded-3xl shadow-2xl w-full max-w-md max-h-[80dvh] flex flex-col overflow-hidden border border-stone-200 dark:border-white/10 animate-in fade-in zoom-in-95 duration-150 focus:outline-none"
      >
        {/* Top Hero Header */}
        <div className="relative shrink-0 bg-gradient-to-br from-[#111318] via-[#171923] to-[#26121A] text-white p-4 sm:p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <img
              src="/icon.svg"
              alt={appName}
              className="w-14 h-14 rounded-2xl shadow-lg border border-white/15 shrink-0"
            />
            <div>
              <div className="flex items-center gap-2">
                <h3 id="about-modal-title" className="font-black text-lg sm:text-xl tracking-tight">
                  {appName}
                </h3>
                <span className="px-2.5 py-0.5 rounded-full bg-rose-500/25 border border-rose-400/40 text-rose-200 text-xs font-extrabold">
                  v{APP_VERSION}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-1">
                {lang === 'ar'
                  ? `تاريخ البناء: ${formattedBuildDate} • يعمل على ويندوز، ماك، أندرويد، وآيفون`
                  : `Build Date: ${formattedBuildDate} • Windows, macOS, Android & iOS`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition shrink-0"
            title={lang === 'ar' ? 'إغلاق' : 'Close'}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 pb-6 space-y-5 flex-1 min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:thin] [scrollbar-gutter:stable]">
          {/* Creator & Copyright Attribution Card */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-[#FAF9F6] to-rose-50/70 dark:from-white/5 dark:to-rose-950/30 border border-rose-200/70 dark:border-white/10 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#111318] text-rose-400 flex items-center justify-center shadow-sm shrink-0">
                <Award className="w-5 h-5" />
              </div>
              <div>
                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
                  {lang === 'ar' ? 'تصميم وتطوير وحقوق الملكية' : 'Designed, Developed & Copyrighted by'}
                </div>
                <div className="font-black text-sm sm:text-base text-[#111216] dark:text-white">
                  {APP_AUTHOR}
                </div>
              </div>
            </div>

            <a
              href={APP_WEBSITE}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-extrabold text-xs shadow-sm transition whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{APP_WEBSITE_LABEL}</span>
              <ExternalLink className="w-3 h-3 opacity-80" />
            </a>
          </div>

          <UpdatesSection lang={lang} hasUnsavedChanges={hasUnsavedChanges} />

          <VersionStatus lang={lang} />

          {/* Release Notes / Changelog */}
          <div className="space-y-3">
            <h4 className="text-xs font-extrabold text-slate-600 dark:text-slate-400 uppercase flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#E11D48]" />
              {lang === 'ar' ? 'سجل الإصدارات والتحديثات' : 'Version History & Release Notes'}
            </h4>

            <div className="space-y-3">
              {CHANGELOG.map((entry, idx) => (
                <details
                  key={entry.version}
                  open={idx === 0}
                  className={`group rounded-2xl border ${
                    idx === 0
                      ? 'bg-[#FAF9F6] dark:bg-white/5 border-rose-200 dark:border-rose-900/50'
                      : 'bg-stone-50/50 dark:bg-white/[0.02] border-stone-200 dark:border-white/10'
                  }`}
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-3.5 [&::-webkit-details-marker]:hidden">
                    <span className="flex items-center gap-2 font-black text-xs sm:text-sm text-rose-700 dark:text-rose-400">
                      <ChevronDown
                        className="w-3.5 h-3.5 transition group-open:rotate-180"
                        aria-hidden="true"
                      />
                      {lang === 'ar' ? `الإصدار v${entry.version}` : `Version v${entry.version}`}
                    </span>
                    <span className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                      {entry.date}
                    </span>
                  </summary>
                  <ul className="space-y-1.5 px-4 pb-4 text-xs text-slate-700 dark:text-slate-300 font-medium">
                    {(lang === 'ar' ? entry.ar : entry.en).map((item, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-rose-700 dark:text-rose-400 font-black mt-0.5">•</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </div>
          </div>

          {/* Footer Copyright */}
          <div className="pt-2 border-t border-stone-200 dark:border-white/10 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 font-bold">
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#059669]" />© {new Date().getFullYear()} {APP_AUTHOR}
            </span>
            <a
              href={APP_WEBSITE}
              target="_blank"
              rel="noopener noreferrer"
              className="text-rose-700 dark:text-rose-400 hover:underline"
            >
              {APP_WEBSITE_LABEL}
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AboutVersionModal;
