import React from 'react';
import { Clock, FileText, FileUp, Plus, Smartphone, Trash2, X } from 'lucide-react';
import { getTranslations } from '../i18n/translations';
import { AppLanguage, RecentPdfFileMeta } from '../types/pdf';
import { APP_VERSION, APP_AUTHOR, APP_WEBSITE, APP_WEBSITE_LABEL } from '../version';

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

  return (
  <div className="flex-1 overflow-y-auto p-4 sm:p-8 flex flex-col items-center">
    <div className="max-w-4xl w-full space-y-6 my-auto">
      {/* Hero Open Card */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 shadow-xl border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 text-center sm:text-start">
          <img
            src="/icon.svg"
            alt="UTS PDF Studio"
            className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl shadow-lg shrink-0"
          />
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-600/10 text-blue-600 dark:text-blue-400 text-xs font-extrabold">
              <span>{t.welcomeTitle}</span>
              <span className="font-mono">v{APP_VERSION}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
              {t.welcomeTitle}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-xl leading-relaxed">
              {t.welcomeSub}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row md:flex-col gap-2.5 w-full md:w-auto shrink-0">
          <button
            type="button"
            onClick={onOpenFilePicker}
            className="py-3.5 px-6 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm shadow-lg shadow-blue-600/20 flex items-center justify-center gap-2 whitespace-nowrap transition active:scale-95"
          >
            <FileUp className="w-5 h-5" />
            <span>{t.choosePdfBtn}</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onCreateBlankPdf}
              className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap transition"
            >
              <Plus className="w-3.5 h-3.5 text-blue-600" />
              <span>{t.newBlankPdf}</span>
            </button>

            <button
              type="button"
              onClick={onLoadSample}
              className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap transition"
            >
              <FileText className="w-3.5 h-3.5 text-indigo-600" />
              <span>{t.openSampleForm}</span>
            </button>
          </div>
        </div>
      </div>

      {/* RECENT FILES SECTION */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 shadow-lg border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-blue-600" />
            <h3 className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">
              {t.recentSectionHeader}
            </h3>
          </div>
          {recentFiles.length > 0 && (
            <button
              type="button"
              onClick={() => void onClearRecent()}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t.clearRecentFiles}</span>
            </button>
          )}
        </div>

        {recentFiles.length === 0 ? (
          <div className="py-8 text-center text-slate-400 text-xs sm:text-sm font-bold border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
            {t.noRecentFiles}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {recentFiles.map((rec) => (
              <div
                key={rec.id}
                onClick={() => onOpenRecent(rec)}
                className="group relative flex items-center gap-3 p-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 cursor-pointer transition"
              >
                <div className="w-12 h-16 rounded-lg bg-white border border-slate-200 dark:border-slate-700 overflow-hidden shrink-0 flex items-center justify-center shadow-sm">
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
                  <p className="font-extrabold text-xs text-slate-900 dark:text-white truncate">
                    {rec.fileName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {rec.totalPages} {t.pagesUnit} • {t.lastPageLabel} {rec.lastPage || 1}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    {new Date(rec.lastOpenedAt).toLocaleDateString(
                      lang === 'ar' ? 'ar-SA' : 'en-US'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void onRemoveRecent(rec.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded-lg hover:bg-red-100 text-slate-400 hover:text-red-600 transition shrink-0"
                  title={t.removeFromRecent}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Welcome Screen Footer: Creator Copyright Attribution + Version + Install on Other Devices */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300">
        <div className="flex items-center gap-2">
          <img src="/icon.svg" alt="" className="w-4 h-4 rounded" />
          <span>{t.developedBy}</span>
          <a
            href={APP_WEBSITE}
            target="_blank"
            rel="noopener noreferrer"
            className="font-black text-blue-600 dark:text-blue-400 hover:underline"
          >
            {APP_AUTHOR} ({APP_WEBSITE_LABEL})
          </a>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenInstall}
            className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-extrabold transition"
          >
            <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
            <span>{t.installOnDevicesBtn}</span>
          </button>

          <button
            type="button"
            onClick={onOpenAbout}
            className="px-2.5 py-1 rounded-xl bg-blue-600/10 hover:bg-blue-600/20 text-blue-700 dark:text-blue-300 font-mono text-xs font-extrabold transition"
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
