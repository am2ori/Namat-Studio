import React from 'react';
import {
  Download,
  Printer,
  Image as ImageIcon,
  Hash,
  FileText,
  Sparkles,
  CheckCircle2,
  ShieldCheck,
  Save,
  FileCheck,
  Share2,
} from 'lucide-react';
import { DocumentToolsCard } from './DocumentToolsCard';
import type { CompressionLevel, CompressionSummary } from '../services/compressPdf';
import { AppLanguage, WatermarkSettings, PageNumberSettings, PdfDocumentMetadata } from '../types/pdf';

interface ToolsAndSaveViewProps {
  watermark: WatermarkSettings;
  onChangeWatermark: (w: WatermarkSettings) => void;
  pageNumbers: PageNumberSettings;
  onChangePageNumbers: (p: PageNumberSettings) => void;
  metadata: PdfDocumentMetadata;
  onChangeMetadata: (m: PdfDocumentMetadata) => void;
  onSaveOverwrite?: () => void;
  onSaveAs?: () => void;
  onExportPdf: () => void;
  onExportFlattened?: () => void;
  onSharePdf?: () => void;
  onExportCurrentPagePng: () => void;
  onPrint: () => void;
  totalPages?: number;
  onExtractRange?: (spec: string) => void;
  onProtectExport?: (password: string) => void;
  onCompress?: (
    level: CompressionLevel,
    onProgress?: (done: number, total: number) => void
  ) => Promise<CompressionSummary | null>;
  isExporting: boolean;
  /** When true, renders compactly inside the docked live-preview inspector drawer. */
  drawer?: boolean;
  lang: AppLanguage;
}

const TEXT = {
  ar: {
    localBadge: 'معالجة محلية آمنة 100% على جهازك',
    heroTitle: 'خيارات حفظ وتصدير ملف الـ PDF',
    heroSub:
      'احفظ التعديلات مباشرة فوق نفس الملف الأصلي، أو احفظه باسم جديد، أو نزّل نسخة معدلة جاهزة للمشاركة والطباعة',
    savingWait: 'جاري الحفظ...',
    saveOverwriteBtn: 'حفظ فوق الملف الأصلي (Ctrl+S)',
    saveAsBtn: 'حفظ باسم...',
    saveCopyBtn: 'تنزيل نسخة معدلة',
    exportFlattenedBtn: 'تصدير نسخة مسطّحة نهائية (للطباعة والإرسال)',
    shareBtn: 'مشاركة الملف',
    savePngBtn: 'حفظ الصفحة كصورة',
    printBtn: 'طباعة',
    wmTitle: 'العلامة المائية',
    wmSub: 'تظهر خلفية شفافة على جميع صفحات المستند',
    wmLabel: 'نص العلامة المائية (أو اختر جاهزاً):',
    wmPlaceholder: 'مثال: نسخة أصلية - سري للغاية',
    wmPresets: ['نسخة أصلية معتمدة', 'سري للغاية', 'مسودة للمراجعة', 'نموذج غير قابل للتداول'],
    wmOpacity: (pct: number) => `الشفافية (${pct}%)`,
    wmFontSize: (sz: number) => `حجم الخط (${sz})`,
    pgTitle: 'ترقيم الصفحات التلقائي',
    pgSub: 'إضافة رقم الصفحة تلقائياً على كل الصفحات',
    pgFormatLabel: 'صيغة الترقيم:',
    pgFormatArabic: 'صفحة 1 من 5',
    pgFormatNumeric: '1 / 5',
    pgPosLabel: 'مكان الرقم في الصفحة:',
    pgPositions: [
      { id: 'bottom-center', label: 'أسفل وسط الصفحة' },
      { id: 'bottom-right', label: 'أسفل يمين الصفحة' },
      { id: 'bottom-left', label: 'أسفل يسار الصفحة' },
      { id: 'top-center', label: 'أعلى وسط الصفحة' },
    ],
    metaTitle: 'خصائص ومعلومات ملف الـ PDF',
    metaSub: 'تعديل اسم الوثيقة والمؤلف والموضوع داخل خصائص الملف',
    docTitleLabel: 'عنوان المستند:',
    docTitlePlaceholder: 'عنوان الملف',
    docAuthorLabel: 'اسم المؤلف / الجهة:',
    docAuthorPlaceholder: 'اسمك أو اسم الشركة',
    docSubjectLabel: 'الموضوع / الوصف:',
    docSubjectPlaceholder: 'وصف مختصر للمستند',
    autoSavedNote: 'جميع الإعدادات أعلاه تُدمج تلقائياً عند حفظ الملف بأي من خيارات الحفظ',
  },
  en: {
    localBadge: '100% Secure Local On-Device Processing',
    heroTitle: 'Save & Export PDF Options',
    heroSub:
      'Save directly over the original PDF file, Save As to a new location, or download a modified copy ready for sharing and printing',
    savingWait: 'Saving...',
    saveOverwriteBtn: 'Save Over Original (Ctrl+S)',
    saveAsBtn: 'Save As...',
    saveCopyBtn: 'Download Modified Copy',
    exportFlattenedBtn: 'Flatten & Export Final PDF',
    shareBtn: 'Share PDF',
    savePngBtn: 'Export Page as PNG',
    printBtn: 'Print',
    wmTitle: 'Document Watermark',
    wmSub: 'Appears as a semi-transparent background across all pages',
    wmLabel: 'Watermark Text (or choose a preset):',
    wmPlaceholder: 'e.g., CONFIDENTIAL - ORIGINAL COPY',
    wmPresets: ['CERTIFIED ORIGINAL', 'CONFIDENTIAL', 'DRAFT FOR REVIEW', 'DO NOT DISTRIBUTE'],
    wmOpacity: (pct: number) => `Opacity (${pct}%)`,
    wmFontSize: (sz: number) => `Font Size (${sz})`,
    pgTitle: 'Automatic Page Numbering',
    pgSub: 'Automatically stamp page numbers across all pages',
    pgFormatLabel: 'Numbering Format:',
    pgFormatArabic: 'صفحة 1 من 5 (Arabic)',
    pgFormatNumeric: '1 / 5 (Numeric)',
    pgPosLabel: 'Position on Page:',
    pgPositions: [
      { id: 'bottom-center', label: 'Bottom Center' },
      { id: 'bottom-right', label: 'Bottom Right' },
      { id: 'bottom-left', label: 'Bottom Left' },
      { id: 'top-center', label: 'Top Center' },
    ],
    metaTitle: 'PDF Document Properties',
    metaSub: 'Edit document title, author, and subject embedded inside the PDF',
    docTitleLabel: 'Document Title:',
    docTitlePlaceholder: 'Document title',
    docAuthorLabel: 'Author / Organization:',
    docAuthorPlaceholder: 'Your name or organization',
    docSubjectLabel: 'Subject / Description:',
    docSubjectPlaceholder: 'Brief description',
    autoSavedNote: 'All settings above are automatically embedded when saving the PDF',
  },
};

export const ToolsAndSaveView: React.FC<ToolsAndSaveViewProps> = ({
  watermark,
  onChangeWatermark,
  pageNumbers,
  onChangePageNumbers,
  metadata,
  onChangeMetadata,
  onSaveOverwrite,
  onSaveAs,
  onExportPdf,
  onExportFlattened,
  onSharePdf,
  onExportCurrentPagePng,
  onPrint,
  totalPages = 0,
  onExtractRange,
  onProtectExport,
  onCompress,
  isExporting,
  drawer = false,
  lang,
}) => {
  const tx = TEXT[lang];

  return (
    <div
      data-testid="tools-and-save-view"
      className={`${
        drawer
          ? 'w-full h-full overflow-y-auto p-3.5 bg-[#FAF9F6] dark:bg-[#14161D]'
          : 'flex-1 overflow-y-auto p-4 sm:p-6 bg-[#FAF9F6] dark:bg-[#0B0C0F]'
      }`}
    >
      <div className={drawer ? 'space-y-4' : 'max-w-4xl mx-auto space-y-6'}>
        {/* Big Hero Save & Export Card */}
        <div
          className={`bg-gradient-to-l from-[#111318] via-[#1B1520] to-[#3B1020] rounded-2xl ${
            drawer ? 'p-4' : 'p-6'
          } text-white shadow-lg border border-white/10 flex flex-col gap-3.5 overflow-hidden`}
        >
          <div className={`space-y-1 ${drawer ? 'text-start' : 'text-center sm:text-start'}`}>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/20 border border-rose-400/30 text-rose-200 text-xs font-bold mb-1 max-w-full">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">{tx.localBadge}</span>
            </div>
            <h2 className={`${drawer ? 'text-lg' : 'text-xl sm:text-2xl'} font-extrabold leading-snug`}>
              {tx.heroTitle}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{tx.heroSub}</p>
          </div>

          <div
            className={
              drawer
                ? 'flex flex-col gap-2 w-full'
                : 'flex flex-wrap items-center justify-center sm:justify-start gap-2.5 max-w-full'
            }
          >
            {onSaveOverwrite && (
              <button
                type="button"
                disabled={isExporting}
                onClick={onSaveOverwrite}
                className={`${
                  drawer
                    ? 'w-full justify-center whitespace-normal text-center leading-snug px-3.5 py-2.5'
                    : 'px-5 py-3 whitespace-nowrap'
                } rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs sm:text-sm shadow-md flex items-center gap-2 transition max-w-full`}
              >
                <Save className="w-4 h-4 shrink-0" />
                <span>{isExporting ? tx.savingWait : tx.saveOverwriteBtn}</span>
              </button>
            )}

            {onSaveAs && (
              <button
                type="button"
                disabled={isExporting}
                onClick={onSaveAs}
                className={`${
                  drawer
                    ? 'w-full justify-center whitespace-normal text-center leading-snug px-3.5 py-2.5'
                    : 'px-4 py-3 whitespace-nowrap'
                } rounded-xl bg-white text-blue-700 hover:bg-blue-50 font-extrabold text-xs sm:text-sm shadow-md flex items-center gap-2 transition max-w-full`}
              >
                <FileCheck className="w-4 h-4 shrink-0" />
                <span>{tx.saveAsBtn}</span>
              </button>
            )}

            <button
              type="button"
              disabled={isExporting}
              onClick={onExportPdf}
              className={`${
                drawer
                  ? 'w-full justify-center whitespace-normal text-center leading-snug px-3.5 py-2.5'
                  : 'px-4 py-3 whitespace-nowrap'
              } rounded-xl bg-blue-800/80 hover:bg-blue-800 text-white font-bold text-xs sm:text-sm flex items-center gap-1.5 transition max-w-full`}
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{tx.saveCopyBtn}</span>
            </button>

            {onExportFlattened && (
              <button
                type="button"
                disabled={isExporting}
                onClick={onExportFlattened}
                className={`${
                  drawer
                    ? 'w-full justify-center whitespace-normal text-center leading-snug px-3.5 py-2.5'
                    : 'px-4 py-3 whitespace-nowrap'
                } rounded-xl bg-[#E11D48] hover:bg-[#BE123C] text-white font-extrabold text-xs sm:text-sm flex items-center gap-1.5 transition shadow-md max-w-full`}
              >
                <FileCheck className="w-4 h-4 shrink-0" />
                <span>{tx.exportFlattenedBtn}</span>
              </button>
            )}

            {onSharePdf && (
              <button
                type="button"
                disabled={isExporting}
                onClick={onSharePdf}
                className={`${
                  drawer
                    ? 'w-full justify-center whitespace-normal text-center leading-snug px-3.5 py-2.5'
                    : 'px-4 py-3 whitespace-nowrap'
                } rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-xs sm:text-sm flex items-center gap-1.5 transition shadow-md max-w-full`}
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>{tx.shareBtn}</span>
              </button>
            )}

            {drawer ? (
              <div className="grid grid-cols-2 gap-2 w-full">
                <button
                  type="button"
                  onClick={onExportCurrentPagePng}
                  className="w-full justify-center whitespace-normal text-center leading-snug px-2.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center gap-1.5 transition border border-white/10"
                >
                  <ImageIcon className="w-4 h-4 shrink-0" />
                  <span>{tx.savePngBtn}</span>
                </button>

                <button
                  type="button"
                  onClick={onPrint}
                  className="w-full justify-center whitespace-normal text-center leading-snug px-2.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center gap-1.5 transition border border-white/10"
                >
                  <Printer className="w-4 h-4 shrink-0" />
                  <span>{tx.printBtn}</span>
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onExportCurrentPagePng}
                  className="px-4 py-3 rounded-xl bg-blue-800/70 hover:bg-blue-800 text-white font-bold text-xs sm:text-sm flex items-center gap-1.5 transition whitespace-nowrap"
                >
                  <ImageIcon className="w-4 h-4 shrink-0" />
                  <span>{tx.savePngBtn}</span>
                </button>

                <button
                  type="button"
                  onClick={onPrint}
                  className="px-4 py-3 rounded-xl bg-blue-800/70 hover:bg-blue-800 text-white font-bold text-xs sm:text-sm flex items-center gap-1.5 transition whitespace-nowrap"
                >
                  <Printer className="w-4 h-4 shrink-0" />
                  <span>{tx.printBtn}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {onExtractRange && onProtectExport && onCompress && (
          <DocumentToolsCard
            lang={lang}
            totalPages={totalPages}
            disabled={isExporting}
            onExtractRange={onExtractRange}
            onProtect={onProtectExport}
            onCompress={onCompress}
          />
        )}

        <div className={drawer ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 md:grid-cols-2 gap-5'}>
          {/* 1. Watermark Card */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-950 text-blue-600 flex items-center justify-center">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900 dark:text-white">{tx.wmTitle}</h3>
                  <p className="text-xs text-slate-500">{tx.wmSub}</p>
                </div>
              </div>
              <input
                type="checkbox"
                aria-label={tx.wmTitle}
                checked={watermark.enabled}
                onChange={(e) => onChangeWatermark({ ...watermark, enabled: e.target.checked })}
                className="w-5 h-5 accent-blue-600 rounded cursor-pointer"
              />
            </div>

            <div className="space-y-3 pt-1">
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1.5">
                  {tx.wmLabel}
                </label>
                <input
                  type="text"
                  aria-label={tx.wmLabel}
                  value={watermark.text}
                  onChange={(e) => onChangeWatermark({ ...watermark, text: e.target.value, enabled: true })}
                  placeholder={tx.wmPlaceholder}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-bold text-slate-900 dark:text-white"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {tx.wmPresets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onChangeWatermark({ ...watermark, text: preset, enabled: true })}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 hover:text-blue-600 transition"
                    >
                      + {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    {tx.wmOpacity(Math.round(watermark.opacity * 100))}
                  </label>
                  <input
                    type="range"
                    aria-label={tx.wmOpacity(Math.round(watermark.opacity * 100))}
                    min="0.08"
                    max="0.5"
                    step="0.02"
                    value={watermark.opacity}
                    onChange={(e) =>
                      onChangeWatermark({
                        ...watermark,
                        opacity: parseFloat(e.target.value),
                        enabled: true,
                      })
                    }
                    className="w-full accent-blue-600"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                    {tx.wmFontSize(watermark.fontSize)}
                  </label>
                  <input
                    type="range"
                    aria-label={tx.wmFontSize(watermark.fontSize)}
                    min="28"
                    max="80"
                    step="4"
                    value={watermark.fontSize}
                    onChange={(e) =>
                      onChangeWatermark({
                        ...watermark,
                        fontSize: parseInt(e.target.value, 10),
                        enabled: true,
                      })
                    }
                    className="w-full accent-blue-600"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 2. Automatic Page Numbering Card */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-600 flex items-center justify-center">
                  <Hash className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900 dark:text-white">{tx.pgTitle}</h3>
                  <p className="text-xs text-slate-500">{tx.pgSub}</p>
                </div>
              </div>
              <input
                type="checkbox"
                aria-label={tx.pgTitle}
                checked={pageNumbers.enabled}
                onChange={(e) => onChangePageNumbers({ ...pageNumbers, enabled: e.target.checked })}
                className="w-5 h-5 accent-emerald-600 rounded cursor-pointer"
              />
            </div>

            <div className="space-y-3 pt-1">
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1.5">
                  {tx.pgFormatLabel}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    aria-pressed={pageNumbers.enabled && pageNumbers.format === 'arabic'}
                    onClick={() => onChangePageNumbers({ ...pageNumbers, format: 'arabic', enabled: true })}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                      pageNumbers.format === 'arabic'
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {tx.pgFormatArabic}
                  </button>
                  <button
                    type="button"
                    aria-pressed={pageNumbers.enabled && pageNumbers.format === 'numeric'}
                    onClick={() => onChangePageNumbers({ ...pageNumbers, format: 'numeric', enabled: true })}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                      pageNumbers.format === 'numeric'
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {tx.pgFormatNumeric}
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1.5">
                  {tx.pgPosLabel}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {tx.pgPositions.map((pos) => (
                    <button
                      key={pos.id}
                      type="button"
                      onClick={() =>
                        onChangePageNumbers({
                          ...pageNumbers,
                          position: pos.id as PageNumberSettings['position'],
                          enabled: true,
                        })
                      }
                      className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition ${
                        pageNumbers.position === pos.id
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {pos.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 3. Document Metadata Editor */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950 text-amber-600 flex items-center justify-center">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-slate-900 dark:text-white">{tx.metaTitle}</h3>
              <p className="text-xs text-slate-500">{tx.metaSub}</p>
            </div>
          </div>

          <div className={drawer ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 sm:grid-cols-3 gap-3'}>
            <div>
              <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                {tx.docTitleLabel}
              </label>
              <input
                type="text"
                aria-label={tx.docTitleLabel}
                value={metadata.title}
                onChange={(e) => onChangeMetadata({ ...metadata, title: e.target.value })}
                placeholder={tx.docTitlePlaceholder}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-bold text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                {tx.docAuthorLabel}
              </label>
              <input
                type="text"
                aria-label={tx.docAuthorLabel}
                value={metadata.author}
                onChange={(e) => onChangeMetadata({ ...metadata, author: e.target.value })}
                placeholder={tx.docAuthorPlaceholder}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-bold text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                {tx.docSubjectLabel}
              </label>
              <input
                type="text"
                aria-label={tx.docSubjectLabel}
                value={metadata.subject}
                onChange={(e) => onChangeMetadata({ ...metadata, subject: e.target.value })}
                placeholder={tx.docSubjectPlaceholder}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-bold text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 font-bold pt-1">
            <CheckCircle2 className="w-4 h-4" />
            <span>{tx.autoSavedNote}</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ToolsAndSaveView;
