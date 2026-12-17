import React, { useRef } from 'react';
import { X, Smartphone, Monitor, WifiOff, Download, CheckCircle2, Share } from 'lucide-react';
import type { AppLanguage } from '../types/pdf';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface InstallAppModalProps {
  isOpen: boolean;
  onClose: () => void;
  canInstallNatively: boolean;
  onTriggerNativeInstall: () => void;
  isOffline: boolean;
  lang: AppLanguage;
}

const TEXT = {
  ar: {
    title: 'تثبيت التطبيق والعمل بدون إنترنت',
    subtitle: 'استخدم ستوديو نمط كتطبيق مستقل على الجوال والكمبيوتر',
    close: 'إغلاق',
    offlineTitle: 'نعم! يعمل 100% بدون إنترنت (Offline Ready)',
    offlineDesc:
      'جميع محركات قراءة وتعديل وتوقيع ودمج الـ PDF مدمجة داخل التطبيق نفسه وتعمل بمعالج جهازك مباشرة دون الحاجة لأي اتصال بالإنترنت بعد فتح التطبيق أو تثبيته.',
    offlineNow: ' (أنت تعمل الآن في وضع عدم الاتصال بنجاح ✓)',
    installNow: 'تثبيت التطبيق الآن بضغطة واحدة على جهازك',
    desktopTitle: '1. على الكمبيوتر (Windows / Mac):',
    desktopPre: 'اضغط على أيقونة ',
    desktopStrong: '"تثبيت التطبيق / Install Namat Studio"',
    desktopPost:
      ' الموجودة في يمين شريط عنوان المتصفح (Chrome أو Edge) ليظهر لك التطبيق بأيقونة مستقلة على سطح المكتب وقائمة ابدأ ويعمل بدون إنترنت.',
    androidTitle: '2. على جوال أندرويد (Android):',
    androidPre: 'افتح قائمة المتصفح (النقاط الثلاث ⋮) ثم اختر ',
    androidStrong1: '"تثبيت التطبيق" (Install App)',
    androidMid: ' أو ',
    androidStrong2: '"الإضافة إلى الشاشة الرئيسية"',
    androidPost: ' لينزل كتطبيق كامل على جوالك.',
    iosTitle: '3. على الآيفون والآيباد (iPhone / iPad):',
    iosPre: 'من متصفح Safari اضغط على زر ',
    iosStrong1: 'المشاركة (Share)',
    iosMid: ' بالأسفل، ثم اختر ',
    iosStrong2: '"إضافة إلى الشاشة الرئيسية" (Add to Home Screen)',
    iosPost: ' ليصبح تطبيقاً مستقلاً بملء الشاشة ويعمل بدون إنترنت.',
    privacy: 'خصوصية تامة: ملفاتك لا تغادر جهازك أبداً سواء كنت متصلاً بالإنترنت أو بدون إنترنت.',
  },
  en: {
    title: 'Install the App & Work Offline',
    subtitle: 'Use Namat Studio as a standalone app on mobile and desktop',
    close: 'Close',
    offlineTitle: 'Yes! Works 100% offline (Offline Ready)',
    offlineDesc:
      'All PDF reading, editing, signing and merging engines are built into the app itself and run directly on your device, with no internet connection needed after opening or installing the app.',
    offlineNow: ' (You are currently working offline successfully ✓)',
    installNow: 'Install the app on your device with one click',
    desktopTitle: '1. On desktop (Windows / Mac):',
    desktopPre: 'Click the ',
    desktopStrong: '"Install Namat Studio"',
    desktopPost:
      ' icon in the browser address bar (Chrome or Edge) to get the app with its own icon on your desktop and Start menu, working offline.',
    androidTitle: '2. On Android phones:',
    androidPre: 'Open the browser menu (three dots ⋮) and choose ',
    androidStrong1: '"Install App"',
    androidMid: ' or ',
    androidStrong2: '"Add to Home screen"',
    androidPost: ' to install it as a full app on your phone.',
    iosTitle: '3. On iPhone / iPad:',
    iosPre: 'In Safari, tap the ',
    iosStrong1: 'Share',
    iosMid: ' button at the bottom, then choose ',
    iosStrong2: '"Add to Home Screen"',
    iosPost: ' to make it a standalone full-screen app that works offline.',
    privacy: 'Complete privacy: your files never leave your device, whether you are online or offline.',
  },
} as const;

export const InstallAppModal: React.FC<InstallAppModalProps> = ({
  isOpen,
  onClose,
  canInstallNatively,
  onTriggerNativeInstall,
  isOffline,
  lang,
}) => {
  const tx = TEXT[lang];
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, isOpen, onClose);

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-modal-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-[#14161D] rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] overflow-y-auto border border-stone-200 dark:border-white/10 animate-in fade-in zoom-in-95 duration-150 focus:outline-none"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 bg-[#FAF9F6]/95 dark:bg-[#111318]/95 backdrop-blur border-b border-stone-200 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#E11D48] text-white flex items-center justify-center shadow-sm shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="install-modal-title"
                className="font-extrabold text-base sm:text-lg text-[#111216] dark:text-white"
              >
                {tx.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">{tx.subtitle}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            title={tx.close}
            aria-label={tx.close}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 dark:hover:bg-slate-700 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Offline Badge */}
          <div className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-4 flex items-start gap-3">
            <WifiOff className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h4 className="font-extrabold text-sm text-emerald-900 dark:text-emerald-200">
                {tx.offlineTitle}
              </h4>
              <p className="text-xs text-emerald-700 dark:text-emerald-300 leading-relaxed">
                {tx.offlineDesc}
                {isOffline && tx.offlineNow}
              </p>
            </div>
          </div>

          {/* Direct 1-Click Install Button if supported by browser (Chrome/Edge Desktop & Android) */}
          {canInstallNatively && (
            <button
              type="button"
              onClick={onTriggerNativeInstall}
              className="w-full py-3.5 px-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 shadow-lg transition transform hover:scale-[1.01]"
            >
              <Download className="w-5 h-5" />
              {tx.installNow}
            </button>
          )}

          {/* Instructions for Desktop & Mobile */}
          <div className="space-y-3">
            {/* 1. Desktop */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900 dark:text-white">
                <Monitor className="w-4 h-4 text-blue-600" />
                <span>{tx.desktopTitle}</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {tx.desktopPre}
                <strong>{tx.desktopStrong}</strong>
                {tx.desktopPost}
              </p>
            </div>

            {/* 2. Android */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900 dark:text-white">
                <Smartphone className="w-4 h-4 text-emerald-600" />
                <span>{tx.androidTitle}</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {tx.androidPre}
                <strong>{tx.androidStrong1}</strong>
                {tx.androidMid}
                <strong>{tx.androidStrong2}</strong>
                {tx.androidPost}
              </p>
            </div>

            {/* 3. iPhone / iPad */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900 dark:text-white">
                <Share className="w-4 h-4 text-indigo-600" />
                <span>{tx.iosTitle}</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {tx.iosPre}
                <strong>{tx.iosStrong1}</strong>
                {tx.iosMid}
                <strong>{tx.iosStrong2}</strong>
                {tx.iosPost}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 pt-1">
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>{tx.privacy}</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default InstallAppModal;
