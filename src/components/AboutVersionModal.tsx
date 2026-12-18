import React, { useRef } from 'react';
import { X, Globe, ShieldCheck, CheckCircle2, Sparkles, ExternalLink, Award } from 'lucide-react';
import { AppLanguage } from '../types/pdf';
import { useFocusTrap } from '../hooks/useFocusTrap';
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
  lang: AppLanguage;
}

export const AboutVersionModal: React.FC<AboutVersionModalProps> = ({ isOpen, onClose, lang }) => {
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
        className="bg-white dark:bg-[#14161D] rounded-t-3xl sm:rounded-3xl shadow-2xl w-full max-w-lg max-h-[92dvh] overflow-y-auto border border-stone-200 dark:border-white/10 animate-in fade-in zoom-in-95 duration-150 focus:outline-none"
      >
        {/* Top Hero Header */}
        <div className="relative bg-gradient-to-br from-[#111318] via-[#171923] to-[#26121A] text-white p-6 flex items-center justify-between gap-4">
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

        <div className="p-5 space-y-5">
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

          {/* Version Status Pill */}
          <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
              {lang === 'ar'
                ? `أنت تستخدم أحدث إصدار مستقر (الإصدار v${APP_VERSION})`
                : `You are running the latest stable release (v${APP_VERSION})`}
            </span>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-emerald-700 text-white">
              v{APP_VERSION}
            </span>
          </div>

          {/* Release Notes / Changelog */}
          <div className="space-y-3">
            <h4 className="text-xs font-extrabold text-slate-600 dark:text-slate-400 uppercase flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#E11D48]" />
              {lang === 'ar' ? 'سجل الإصدارات والتحديثات' : 'Version History & Release Notes'}
            </h4>

            <div className="space-y-3">
              {CHANGELOG.map((entry, idx) => (
                <div
                  key={entry.version}
                  className={`p-4 rounded-2xl border ${
                    idx === 0
                      ? 'bg-[#FAF9F6] dark:bg-white/5 border-rose-200 dark:border-rose-900/50'
                      : 'bg-stone-50/50 dark:bg-white/[0.02] border-stone-200 dark:border-white/10'
                  } space-y-2`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-black text-xs sm:text-sm text-rose-700 dark:text-rose-400">
                      {lang === 'ar' ? `الإصدار v${entry.version}` : `Version v${entry.version}`}
                    </span>
                    <span className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                      {entry.date}
                    </span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 font-medium">
                    {(lang === 'ar' ? entry.ar : entry.en).map((item, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-rose-700 dark:text-rose-400 font-black mt-0.5">•</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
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
