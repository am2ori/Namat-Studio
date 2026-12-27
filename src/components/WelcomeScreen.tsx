import React, { useEffect, useState } from 'react';
import { Clock, FileText, FileUp, HardDrive, Plus, Smartphone, Trash2, X } from 'lucide-react';
import { getTranslations } from '../i18n/translations';
import { AppLanguage, RecentPdfFileMeta } from '../types/pdf';
import { APP_VERSION, APP_AUTHOR, APP_WEBSITE, APP_WEBSITE_LABEL } from '../version';
import { getPlatform, isStandalonePwa } from '../platform';

function formatBytesMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (mb < 10) return `${mb.toFixed(1)} MB`;
  return `${Math.round(mb)} MB`;
}

interface WelcomeScreenProps {
  lang: AppLanguage;
  recentFiles: RecentPdfFileMeta[];
  onOpenFilePicker: () => void;
  onCreateBlankPdf: () => void;
  onLoadSample: () => void;
  onOpenRecent: (rec: RecentPdfFileMeta) => void;
  onRemoveRecent: (id: string) => Promise<void>;
  onClearRecent: () => Promise<void>;
  onOpenInstall: () => void;
  onOpenAbout: () => void;
}

/** Start screen: open / create a file, the recent-files list, credits, install and version links. */
export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  lang,
  recentFiles,
  onOpenFilePicker,
  onCreateBlankPdf,
  onLoadSample,
  onOpenRecent,
  onRemoveRecent,
  onClearRecent,
  onOpenInstall,
  onOpenAbout,
}) => {
  const t = getTranslations(lang);
  const isBrowser = getPlatform().kind === 'browser' && !isStandalonePwa();
  const [storageInfo, setStorageInfo] = useState<{ usage: number; quota?: number } | null>(null);

  useEffect(() => {
    let active = true;
    navigator.storage
      ?.estimate?.()
      .then((est) => {
        if (active && typeof est.usage === 'number') {
          setStorageInfo({ usage: est.usage, quota: est.quota });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [recentFiles.length]);

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-8 flex flex-col items-center">
      <div className="max-w-4xl w-full space-y-6 my-auto">
        {/* Hero Open Card */}
        <div className="bg-white dark:bg-[#14161D] rounded-3xl p-6 sm:p-8 shadow-xl border border-stone-200/90 dark:border-white/10 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 text-center sm:text-start">
            <img
              src="/icon.svg"
              alt={t.welcomeTitle}
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl shadow-lg shrink-0"
            />
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-600/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 text-xs font-extrabold">
                <span>{t.productBadge}</span>
                <span className="font-mono">v{APP_VERSION}</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-[#111216] dark:text-white">
                {t.welcomeTitle}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-xl leading-relaxed">
                {t.welcomeSub}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row md:flex-col gap-2.5 w-full md:w-auto shrink-0">
            <button
              type="button"
              onClick={onOpenFilePicker}
              className="py-3.5 px-6 rounded-2xl bg-[#E11D48] hover:bg-[#BE123C] text-white font-extrabold text-sm shadow-lg shadow-rose-600/20 flex items-center justify-center gap-2 whitespace-nowrap transition active:scale-95"
            >
              <FileUp className="w-5 h-5" />
              <span>{t.choosePdfBtn}</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onCreateBlankPdf}
                className="py-2 px-3 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-white/5 dark:hover:bg-white/10 text-[#111216] dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap transition"
              >
                <Plus className="w-3.5 h-3.5 text-[#E11D48] dark:text-rose-400" />
                <span>{t.newBlankPdf}</span>
              </button>

              <button
                type="button"
                onClick={onLoadSample}
                className="py-2 px-3 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-white/5 dark:hover:bg-white/10 text-[#111216] dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap transition"
              >
                <FileText className="w-3.5 h-3.5 text-[#059669] dark:text-emerald-400" />
                <span>{t.openSampleForm}</span>
              </button>
            </div>
          </div>
        </div>

        {/* RECENT FILES SECTION */}
        <div className="bg-white dark:bg-[#14161D] rounded-3xl p-5 sm:p-6 shadow-lg border border-stone-200/90 dark:border-white/10 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Clock className="w-5 h-5 text-[#E11D48] dark:text-rose-400" />
              <h3 className="font-extrabold text-sm sm:text-base text-[#111216] dark:text-white">
                {t.recentSectionHeader}
              </h3>
              {storageInfo && storageInfo.usage > 0 && (
                <span
                  data-testid="storage-usage-pill"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-100 dark:bg-white/5 text-[10px] font-bold text-slate-500 dark:text-slate-400"
                >
                  <HardDrive className="w-3 h-3" />
                  <span>
                    {lang === 'ar' ? 'التخزين المحلي:' : 'Local:'} {formatBytesMb(storageInfo.usage)}
                  </span>
                </span>
              )}
            </div>
            {recentFiles.length > 0 && (
              <button
                type="button"
                onClick={() => void onClearRecent()}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t.clearRecentFiles}</span>
              </button>
            )}
          </div>

          {recentFiles.length === 0 ? (
            <div className="py-8 text-center text-slate-500 dark:text-slate-400 text-xs sm:text-sm font-bold border-2 border-dashed border-stone-200 dark:border-white/10 rounded-2xl">
              {t.noRecentFiles}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {recentFiles.map((rec) => (
                <div
                  key={rec.id}
                  className="group relative flex items-center gap-3 p-2.5 rounded-2xl border border-stone-200 dark:border-white/10 hover:border-rose-500 dark:hover:border-rose-400 bg-[#FAF9F6] dark:bg-white/[0.03] hover:bg-rose-50/40 dark:hover:bg-rose-950/20 cursor-pointer transition"
                >
                  <div className="w-12 h-16 rounded-lg bg-white border border-stone-200 dark:border-white/10 overflow-hidden shrink-0 flex items-center justify-center shadow-sm">
                    {rec.thumbnailDataUrl ? (
                      <img
                        src={rec.thumbnailDataUrl}
                        alt={rec.fileName}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <img src="/icon.svg" alt="" className="w-7 h-7" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    {/* The whole card opens the file; the button inside makes it reachable with the keyboard. */}
                    <button
                      type="button"
                      onClick={() => onOpenRecent(rec)}
                      title={rec.fileName}
                      className="block w-full text-start font-extrabold text-xs text-[#111216] dark:text-white truncate after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-rose-500"
                    >
                      {rec.fileName}
                    </button>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {rec.totalPages} {t.pagesUnit} • {t.lastPageLabel} {rec.lastPage || 1}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {new Date(rec.lastOpenedAt).toLocaleDateString(lang === 'ar' ? 'ar-SA' : 'en-US')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onRemoveRecent(rec.id)}
                    className="relative opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1 rounded-lg hover:bg-rose-100 text-slate-400 hover:text-rose-600 transition shrink-0"
                    title={t.removeFromRecent}
                    aria-label={`${t.removeFromRecent}: ${rec.fileName}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Welcome Screen Footer: Creator Copyright Attribution + Version + Install on Other Devices */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-white/90 dark:bg-[#14161D]/90 border border-stone-200/90 dark:border-white/10 text-xs font-bold text-slate-600 dark:text-slate-300">
          <div className="flex items-center gap-2">
            <img src="/icon.svg" alt="" className="w-4 h-4 rounded" />
            <span>{t.developedBy}</span>
            <a
              href={APP_WEBSITE}
              target="_blank"
              rel="noopener noreferrer"
              className="font-black text-[#E11D48] dark:text-rose-400 hover:underline"
            >
              {APP_AUTHOR} ({APP_WEBSITE_LABEL})
            </a>
          </div>

          <div className="flex items-center gap-2">
            {isBrowser && (
              <button
                type="button"
                onClick={onOpenInstall}
                className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-white/5 dark:hover:bg-white/10 text-[#111216] dark:text-slate-200 text-xs font-extrabold transition"
              >
                <Smartphone className="w-3.5 h-3.5 text-[#059669] dark:text-emerald-400" />
                <span>{t.installOnDevicesBtn}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenAbout}
              className="px-2.5 py-1 rounded-xl bg-rose-600/10 hover:bg-rose-600/20 text-rose-700 dark:text-rose-300 font-mono text-xs font-extrabold transition"
            >
              {t.versionLabel} v{APP_VERSION}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default WelcomeScreen;
