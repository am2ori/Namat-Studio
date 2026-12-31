import React, { useRef, useState, useEffect } from 'react';
import { X, Stamp, Check } from 'lucide-react';
import { plainDataUrl } from '../services/cleanPicture';
import { generateStampDataUrl } from '../services/pdfEngine';
import { AppLanguage } from '../types/pdf';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface StampModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectStamp: (dataUrl: string) => void;
  lang: AppLanguage;
}

const STAMP_PRESETS = [
  {
    id: 'approved',
    titleAr: 'مُـعـتـمَـد ✓',
    titleEn: 'APPROVED ✓',
    subtitleText: 'APPROVED',
    color: '#15803d',
    bgColor: 'rgba(220, 252, 231, 0.92)',
    borderColor: '#16a34a',
  },
  {
    id: 'confidential',
    titleAr: 'سِـرِّي للـغـايـة',
    titleEn: 'CONFIDENTIAL',
    subtitleText: 'TOP SECRET',
    color: '#b91c1c',
    bgColor: 'rgba(254, 226, 226, 0.92)',
    borderColor: '#dc2626',
  },
  {
    id: 'reviewed',
    titleAr: 'تـمّـت الـمـراجـعـة',
    titleEn: 'REVIEWED',
    subtitleText: 'VERIFIED',
    color: '#1d4ed8',
    bgColor: 'rgba(219, 234, 254, 0.92)',
    borderColor: '#2563eb',
  },
  {
    id: 'urgent',
    titleAr: 'عــاجِــل جــداً',
    titleEn: 'URGENT',
    subtitleText: 'PRIORITY',
    color: '#c2410c',
    bgColor: 'rgba(255, 237, 213, 0.92)',
    borderColor: '#ea580c',
  },
  {
    id: 'paid',
    titleAr: 'مَـدفـوع بالكـامـل',
    titleEn: 'PAID IN FULL',
    subtitleText: 'PAID',
    color: '#0f766e',
    bgColor: 'rgba(204, 251, 241, 0.92)',
    borderColor: '#0d9488',
  },
  {
    id: 'draft',
    titleAr: 'مُـسـوَّدة أولـيـة',
    titleEn: 'DRAFT COPY',
    subtitleText: 'DRAFT',
    color: '#475569',
    bgColor: 'rgba(241, 245, 249, 0.92)',
    borderColor: '#64748b',
  },
];

const TEXT = {
  ar: {
    title: 'الأختام الرسمية الجاهزة والمخصصة',
    subtitle: 'اضغط على أي ختم لوضعه مباشرة على الصفحة الحالية',
    includeDateLabel: 'إضافة تاريخ اليوم تلقائياً داخل الختم',
    customLabel: 'أو صمّم ختمك الخاص باسمك أو اسم شركتك:',
    titlePlaceholder: 'العنوان الرئيسي (مثال: معتمد)',
    subtitlePlaceholder: 'السطر الثاني (اسم الجهة أو الشركة)',
    insertCustomBtn: 'إدراج الختم المخصص',
    defaultCustomTitle: 'معتمد من الإدارة',
  },
  en: {
    title: 'Official & Custom Stamps',
    subtitle: 'Click any preset stamp to place it directly on the current page',
    includeDateLabel: "Automatically include today's date inside the stamp",
    customLabel: 'Or design a custom stamp with your name or company:',
    titlePlaceholder: 'Main Title (e.g., APPROVED)',
    subtitlePlaceholder: 'Subtitle (Company or Department)',
    insertCustomBtn: 'Insert Custom Stamp',
    defaultCustomTitle: 'APPROVED BY MANAGEMENT',
  },
};

export const StampModal: React.FC<StampModalProps> = ({ isOpen, onClose, onSelectStamp, lang }) => {
  const tx = TEXT[lang];
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, isOpen, onClose);
  const [customTitle, setCustomTitle] = useState(tx.defaultCustomTitle);
  const [customSubtitle, setCustomSubtitle] = useState('NAMAT STUDIO');
  const [includeDate, setIncludeDate] = useState(true);

  useEffect(() => {
    setCustomTitle(TEXT[lang].defaultCustomTitle);
  }, [lang]);

  if (!isOpen) return null;

  const handlePresetClick = (preset: (typeof STAMP_PRESETS)[0]) => {
    const dataUrl = generateStampDataUrl({
      titleAr: lang === 'ar' ? preset.titleAr : preset.titleEn,
      subtitleText: preset.subtitleText,
      color: preset.color,
      bgColor: preset.bgColor,
      borderColor: preset.borderColor,
      includeDate,
    });
    onSelectStamp(plainDataUrl(dataUrl));
    onClose();
  };

  const handleCustomStamp = () => {
    if (!customTitle.trim()) return;
    const dataUrl = generateStampDataUrl({
      titleAr: customTitle.trim(),
      subtitleText: customSubtitle.trim() || 'OFFICIAL STAMP',
      color: '#1e40af',
      bgColor: 'rgba(239, 246, 255, 0.94)',
      borderColor: '#2563eb',
      includeDate,
    });
    onSelectStamp(plainDataUrl(dataUrl));
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-0 sm:p-4"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="stamp-modal-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] overflow-y-auto border border-slate-200 dark:border-slate-700 animate-in fade-in zoom-in-95 duration-150 focus:outline-none"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-3.5 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <Stamp className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="stamp-modal-title"
                className="font-bold text-base sm:text-lg text-slate-900 dark:text-white"
              >
                {tx.title}
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">{tx.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            title={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 dark:hover:bg-slate-700 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {/* Date toggle */}
          <label className="flex items-center justify-between bg-slate-50 dark:bg-slate-900/60 px-3.5 py-2.5 rounded-xl cursor-pointer">
            <span className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200">
              {tx.includeDateLabel}
            </span>
            <input
              type="checkbox"
              checked={includeDate}
              onChange={(e) => setIncludeDate(e.target.checked)}
              className="w-5 h-5 accent-blue-600 rounded cursor-pointer"
            />
          </label>

          {/* Ready Presets Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {STAMP_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handlePresetClick(preset)}
                className="flex flex-col items-center justify-center p-2.5 sm:p-3 rounded-xl border-2 transition hover:scale-[1.03] active:scale-95 shadow-sm"
                style={{
                  backgroundColor: preset.bgColor,
                  borderColor: preset.borderColor,
                  color: preset.color,
                }}
              >
                <span className="font-extrabold text-sm sm:text-base">
                  {lang === 'ar' ? preset.titleAr : preset.titleEn}
                </span>
                <span className="text-[10px] font-bold opacity-80 mt-0.5">{preset.subtitleText}</span>
              </button>
            ))}
          </div>

          {/* Custom Stamp Creator */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-700 space-y-2.5">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 block">
              {tx.customLabel}
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                aria-label={tx.titlePlaceholder}
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder={tx.titlePlaceholder}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm font-bold text-slate-900 dark:text-white"
              />
              <input
                type="text"
                aria-label={tx.subtitlePlaceholder}
                value={customSubtitle}
                onChange={(e) => setCustomSubtitle(e.target.value)}
                placeholder={tx.subtitlePlaceholder}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm font-bold text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="button"
              onClick={handleCustomStamp}
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow transition"
            >
              <Check className="w-4 h-4" />
              {tx.insertCustomBtn}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StampModal;
