import React, { useEffect, useState } from 'react';
import {
  RotateCw,
  RotateCcw,
  Trash2,
  Copy,
  ArrowRight,
  ArrowLeft,
  FilePlus2,
  Scissors,
  PlusSquare,
  CheckSquare,
  Square,
  Eye,
} from 'lucide-react';
import { AppLanguage } from '../types/pdf';
import { countedPages } from '../services/countedWords';
import { LazyThumbFrame } from './LazyThumbFrame';
import { PageThumb } from './PageThumb';

interface PageOrganizerViewProps {
  thumbnails: string[];
  requestThumbnail?: (pageNumber: number) => void;
  cancelThumbnail?: (pageNumber: number) => void;
  currentPage: number;
  onSelectPageToView: (pageNumber: number) => void;
  onRotatePage: (pageNumber: number, delta: 90 | -90) => void;
  onRotateAll: (delta: 90 | -90) => void;
  onDeletePage: (pageNumber: number) => void;
  onDuplicatePage: (pageNumber: number) => void;
  onMovePage: (fromPage: number, toPage: number) => void;
  onInsertBlankPage: (afterPage: number) => void;
  onMergeFiles: (files: FileList) => void;
  onExtractSelectedPages: (pageNumbers: number[]) => void;
  lang: AppLanguage;
}

const TEXT = {
  ar: {
    headerTitle: (count: number) => `طاولة ترتيب وإدارة الصفحات (${countedPages(count, 'ar')})`,
    headerSub: 'دوّر الصفحات، غيّر ترتيبها، احذف أو ادمج ملفات PDF إضافية بضغطة واحدة',
    mergeBtn: 'دمج ملف PDF',
    blankPageBtn: 'صفحة فارغة',
    rotateAllBtn: 'تدوير الكل',
    selectAllBtn: 'تحديد الكل',
    extractSelectedBtn: (count: number) => `استخراج المحدد (${count})`,
    pageLabel: (num: number) => `صفحة ${num}`,
    viewBtn: 'عرض',
    loadingPreview: 'جاري المعاينة...',
    moveBackward: 'تقديم الصفحة للأمام',
    moveForward: 'تأخير الصفحة للخلف',
    rotateRight: 'تدوير لليمين 90°',
    rotateLeft: 'تدوير لليسار 90°',
    duplicatePage: 'تكرار الصفحة',
    deletePage: 'حذف الصفحة',
  },
  en: {
    headerTitle: (count: number) => `Page Organizer & Manager (${countedPages(count, 'en')})`,
    headerSub: 'Rotate, reorder, duplicate, delete, or merge additional PDF files with one click',
    mergeBtn: 'Merge PDF',
    blankPageBtn: 'Blank Page',
    rotateAllBtn: 'Rotate All',
    selectAllBtn: 'Select All',
    extractSelectedBtn: (count: number) => `Extract Selected (${count})`,
    pageLabel: (num: number) => `Page ${num}`,
    viewBtn: 'View',
    loadingPreview: 'Rendering...',
    moveBackward: 'Move Page Earlier',
    moveForward: 'Move Page Later',
    rotateRight: 'Rotate Clockwise 90°',
    rotateLeft: 'Rotate Counter-Clockwise 90°',
    duplicatePage: 'Duplicate Page',
    deletePage: 'Delete Page',
  },
};

export const PageOrganizerView: React.FC<PageOrganizerViewProps> = ({
  thumbnails,
  requestThumbnail,
  cancelThumbnail,
  currentPage,
  onSelectPageToView,
  onRotatePage,
  onRotateAll,
  onDeletePage,
  onDuplicatePage,
  onMovePage,
  onInsertBlankPage,
  onMergeFiles,
  onExtractSelectedPages,
  lang,
}) => {
  const tx = TEXT[lang];
  const [selectedPages, setSelectedPages] = useState<number[]>([]);

  // The numbers of the selected pages mean other pages once pages are added, deleted or moved.
  useEffect(() => setSelectedPages([]), [thumbnails.length]);
  const movePage = (from: number, to: number) => {
    setSelectedPages([]);
    onMovePage(from, to);
  };

  const toggleSelect = (pageNumber: number) => {
    setSelectedPages((prev) =>
      prev.includes(pageNumber)
        ? prev.filter((p) => p !== pageNumber)
        : [...prev, pageNumber].sort((a, b) => a - b)
    );
  };

  const selectAll = () => {
    if (selectedPages.length === thumbnails.length) {
      setSelectedPages([]);
    } else {
      setSelectedPages(thumbnails.map((_, i) => i + 1));
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-3 sm:p-6 bg-slate-100/90 dark:bg-slate-950">
      <div className="max-w-6xl mx-auto space-y-4 sm:space-y-5">
        {/* Top Action Banner */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-3.5 sm:p-5 shadow-sm border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-xl font-extrabold text-slate-900 dark:text-white">
              {tx.headerTitle(thumbnails.length)}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{tx.headerSub}</p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {/* Merge PDF Button */}
            <label className="flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold cursor-pointer shadow-sm transition whitespace-nowrap">
              <FilePlus2 className="w-4 h-4 shrink-0" />
              <span>{tx.mergeBtn}</span>
              <input
                type="file"
                accept="application/pdf"
                multiple
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) onMergeFiles(e.target.files);
                  e.target.value = ''; // the same file can be chosen again
                }}
                className="hidden"
              />
            </label>

            {/* Add Blank Page */}
            <button
              type="button"
              onClick={() => onInsertBlankPage(thumbnails.length)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-bold transition whitespace-nowrap"
            >
              <PlusSquare className="w-4 h-4 text-blue-600 shrink-0" />
              <span>{tx.blankPageBtn}</span>
            </button>

            {/* Rotate All */}
            <button
              type="button"
              onClick={() => onRotateAll(90)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-bold transition whitespace-nowrap"
            >
              <RotateCw className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>{tx.rotateAllBtn}</span>
            </button>

            {/* Select All */}
            <button
              type="button"
              onClick={selectAll}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-bold transition whitespace-nowrap"
            >
              {selectedPages.length === thumbnails.length ? (
                <CheckSquare className="w-4 h-4 text-blue-600 shrink-0" />
              ) : (
                <Square className="w-4 h-4 shrink-0" />
              )}
              <span>{tx.selectAllBtn}</span>
            </button>

            {selectedPages.length > 0 && (
              <button
                type="button"
                onClick={() => onExtractSelectedPages(selectedPages)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-bold shadow-sm transition whitespace-nowrap"
              >
                <Scissors className="w-4 h-4 shrink-0" />
                <span>{tx.extractSelectedBtn(selectedPages.length)}</span>
              </button>
            )}
          </div>
        </div>

        {/* Pages Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
          {thumbnails.map((thumb, idx) => {
            const pageNum = idx + 1;
            const isSelected = selectedPages.includes(pageNum);
            const isCurrent = currentPage === pageNum;

            return (
              <div
                key={pageNum}
                className={`group relative bg-white dark:bg-slate-900 rounded-2xl p-2.5 sm:p-3 border-2 transition shadow-sm hover:shadow-md flex flex-col ${
                  isSelected
                    ? 'border-emerald-500 ring-2 ring-emerald-500/20'
                    : isCurrent
                      ? 'border-blue-600'
                      : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                {/* Card Top Header */}
                <div className="flex items-center justify-between mb-2">
                  <button
                    type="button"
                    onClick={() => toggleSelect(pageNum)}
                    className="flex items-center gap-1 text-xs font-extrabold text-slate-700 dark:text-slate-200 hover:text-blue-600"
                  >
                    {isSelected ? (
                      <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span>{tx.pageLabel(pageNum)}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectPageToView(pageNum)}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 hover:bg-blue-100 text-[11px] font-bold transition"
                  >
                    <Eye className="w-3 h-3" />
                    <span>{tx.viewBtn}</span>
                  </button>
                </div>

                {/* Page Thumbnail Preview */}
                <LazyThumbFrame
                  pageNumber={pageNum}
                  hasThumb={!!thumb}
                  requestThumbnail={requestThumbnail}
                  cancelThumbnail={cancelThumbnail}
                  onClick={() => onSelectPageToView(pageNum)}
                  className="relative flex-1 bg-slate-100 dark:bg-slate-950 rounded-xl overflow-hidden flex items-center justify-center min-h-[150px] sm:min-h-[210px] p-1.5 sm:p-2 cursor-pointer border border-slate-200/70 dark:border-slate-800"
                >
                  {thumb ? (
                    <PageThumb
                      pageNumber={pageNum}
                      src={thumb}
                      alt={tx.pageLabel(pageNum)}
                      className="max-h-44 sm:max-h-56 w-auto object-contain rounded shadow-sm transition group-hover:scale-[1.02]"
                    />
                  ) : (
                    <span className="text-[11px] text-slate-400">{tx.loadingPreview}</span>
                  )}
                </LazyThumbFrame>

                {/* Easy 1-Click Page Actions */}
                <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-6 gap-0.5 sm:gap-1">
                  <button
                    type="button"
                    disabled={pageNum === 1}
                    onClick={() => movePage(pageNum, pageNum - 1)}
                    className="p-1.5 sm:p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 flex items-center justify-center text-slate-600 dark:text-slate-300"
                    title={tx.moveBackward}
                  >
                    {lang === 'ar' ? (
                      <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    ) : (
                      <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={pageNum === thumbnails.length}
                    onClick={() => movePage(pageNum, pageNum + 1)}
                    className="p-1.5 sm:p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 flex items-center justify-center text-slate-600 dark:text-slate-300"
                    title={tx.moveForward}
                  >
                    {lang === 'ar' ? (
                      <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onRotatePage(pageNum, 90)}
                    className="p-1.5 sm:p-2 rounded-lg hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-center text-blue-600"
                    title={tx.rotateRight}
                  >
                    <RotateCw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onRotatePage(pageNum, -90)}
                    className="p-1.5 sm:p-2 rounded-lg hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-center text-blue-600"
                    title={tx.rotateLeft}
                  >
                    <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onDuplicatePage(pageNum)}
                    className="p-1.5 sm:p-2 rounded-lg hover:bg-emerald-50 dark:hover:bg-slate-800 flex items-center justify-center text-emerald-600"
                    title={tx.duplicatePage}
                  >
                    <Copy className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>

                  <button
                    type="button"
                    disabled={thumbnails.length <= 1}
                    // The second half of a double click would hit the page that moved up in the meantime.
                    onClick={(e) => e.detail < 2 && onDeletePage(pageNum)}
                    className="p-1.5 sm:p-2 rounded-lg hover:bg-red-50 dark:hover:bg-slate-800 disabled:opacity-30 flex items-center justify-center text-red-600"
                    title={tx.deletePage}
                  >
                    <Trash2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default PageOrganizerView;
