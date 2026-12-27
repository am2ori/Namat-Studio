import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  PanelRight,
  Presentation,
  Scan,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getTranslations } from '../i18n/translations';
import { AppLanguage } from '../types/pdf';
import type { ZoomMode } from '../services/viewPrefs';
import { APP_VERSION, APP_AUTHOR } from '../version';
import { scrollSideways } from '../services/scrollSideways';

interface StatusBarProps {
  lang: AppLanguage;
  currentPage: number;
  totalPages: number;
  /** Text of the "go to page" box: kept by the parent so it follows the current page. */
  pageInputText: string;
  onPageInputTextChange: (text: string) => void;
  onJumpToPage: (pageNumber: number) => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onOpenAbout: () => void;
  onStartPresentation: () => void;
  scale: number;
  zoomMode: ZoomMode;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFitWidth: () => void;
  onFitPage: () => void;
}

/** Bottom bar: page navigation (buttons, number box, slider), zoom, slideshow and sidebar toggle. */
export const StatusBar: React.FC<StatusBarProps> = ({
  lang,
  currentPage,
  totalPages,
  pageInputText,
  onPageInputTextChange,
  onJumpToPage,
  sidebarOpen,
  onToggleSidebar,
  onOpenAbout,
  onStartPresentation,
  scale,
  zoomMode,
  onZoomOut,
  onZoomIn,
  onFitWidth,
  onFitPage,
}) => {
  const t = getTranslations(lang);

  return (
    <footer
      onWheel={scrollSideways}
      className="bg-white dark:bg-[#14161D] border-t border-stone-200 dark:border-white/10 px-2.5 py-1.5 pb-safe px-safe flex items-center justify-between gap-2 z-30 shrink-0 overflow-x-auto no-scrollbar"
    >
      {/* Left: Sidebar Toggle + Version & Attribution Pill */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold whitespace-nowrap transition ${
            sidebarOpen
              ? 'bg-[#E11D48] text-white'
              : 'bg-stone-100 dark:bg-white/5 text-slate-700 dark:text-slate-200'
          }`}
        >
          <PanelRight className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{t.menuPages}</span>
        </button>

        <button
          type="button"
          onClick={onOpenAbout}
          className="hidden xl:flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:text-[#E11D48] dark:hover:text-rose-400 whitespace-nowrap transition"
        >
          <span>{t.brandShort}</span>
          <span>v{APP_VERSION}</span>
          <span>•</span>
          <span>{APP_AUTHOR}</span>
        </button>
      </div>

      {/* Center: First / Prev / Direct Page Input / Total / Next / Last + Interactive Page Slider */}
      <div className="flex items-center gap-1.5 bg-stone-100 dark:bg-[#0B0C0F] px-2 py-1 rounded-xl shrink-0">
        {/* First Page */}
        <button
          type="button"
          disabled={currentPage <= 1}
          onClick={() => onJumpToPage(1)}
          className="p-1 rounded-lg hover:bg-white dark:hover:bg-white/10 disabled:opacity-30 transition"
          title={t.firstPage}
          aria-label={t.firstPage}
        >
          {lang === 'ar' ? (
            <ChevronsRight className="w-3.5 h-3.5" />
          ) : (
            <ChevronsLeft className="w-3.5 h-3.5" />
          )}
        </button>

        {/* Previous Page */}
        <button
          type="button"
          disabled={currentPage <= 1}
          onClick={() => onJumpToPage(currentPage - 1)}
          className="p-1 rounded-lg hover:bg-white dark:hover:bg-white/10 disabled:opacity-30 transition"
          title={t.prevPage}
          aria-label={t.prevPage}
        >
          {lang === 'ar' ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>

        {/* Direct Page Jump Input */}
        <div className="flex items-center gap-1 text-xs font-extrabold whitespace-nowrap">
          <input
            type="text"
            inputMode="numeric"
            value={pageInputText}
            onChange={(e) => onPageInputTextChange(e.target.value.replace(/[^0-9]/g, ''))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const num = parseInt(pageInputText, 10);
                if (!isNaN(num)) onJumpToPage(num);
              }
            }}
            onBlur={() => {
              const num = parseInt(pageInputText, 10);
              if (!isNaN(num)) onJumpToPage(num);
              else onPageInputTextChange(String(currentPage));
            }}
            className="w-11 text-center py-0.5 rounded-md bg-white dark:bg-[#14161D] border border-stone-300 dark:border-white/15 text-xs font-black focus:outline-none focus:ring-2 focus:ring-rose-500"
            title={lang === 'ar' ? 'اكتب رقم الصفحة واضغط Enter' : 'Type page number & press Enter'}
            aria-label={lang === 'ar' ? 'رقم الصفحة' : 'Page number'}
          />
          <span className="text-slate-700 dark:text-slate-300">
            {t.ofLabel} {totalPages}
          </span>
        </div>

        {/* Next Page */}
        <button
          type="button"
          disabled={currentPage >= totalPages}
          onClick={() => onJumpToPage(currentPage + 1)}
          className="p-1 rounded-lg hover:bg-white dark:hover:bg-white/10 disabled:opacity-30 transition"
          title={t.nextPage}
          aria-label={t.nextPage}
        >
          {lang === 'ar' ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>

        {/* Last Page */}
        <button
          type="button"
          disabled={currentPage >= totalPages}
          onClick={() => onJumpToPage(totalPages)}
          className="p-1 rounded-lg hover:bg-white dark:hover:bg-white/10 disabled:opacity-30 transition"
          title={t.lastPage}
          aria-label={t.lastPage}
        >
          {lang === 'ar' ? (
            <ChevronsLeft className="w-3.5 h-3.5" />
          ) : (
            <ChevronsRight className="w-3.5 h-3.5" />
          )}
        </button>

        {/* Quick Page Scrubber Slider (when document has > 2 pages) */}
        {totalPages > 2 && (
          <input
            type="range"
            min={1}
            max={totalPages}
            value={currentPage}
            onChange={(e) => onJumpToPage(Number(e.target.value))}
            className="hidden md:block w-24 lg:w-32 accent-[#E11D48] cursor-pointer ms-1"
            title={`${t.pageLabel} ${currentPage} / ${totalPages}`}
            aria-label={`${t.pageLabel} ${currentPage} / ${totalPages}`}
          />
        )}
      </div>

      {/* Right: Slideshow + Zoom Controls */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onStartPresentation}
          className="p-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-400 hover:bg-emerald-100 transition"
          title={t.startSlideshow}
          aria-label={t.startSlideshow}
        >
          <Presentation className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onZoomOut}
          className="p-1.5 rounded-xl bg-stone-100 dark:bg-white/5 hover:bg-stone-200 dark:hover:bg-white/10 transition"
          title={lang === 'ar' ? 'تصغير' : 'Zoom Out'}
          aria-label={lang === 'ar' ? 'تصغير' : 'Zoom Out'}
        >
          <ZoomOut className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onFitWidth}
          className={`flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-extrabold whitespace-nowrap transition ${
            zoomMode === 'width'
              ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400'
              : 'bg-stone-100 dark:bg-white/5 text-slate-700 dark:text-slate-300'
          }`}
          title={t.fitWidth}
          aria-pressed={zoomMode === 'width'}
        >
          <span data-testid="zoom-percent">{Math.round(scale * 100)}%</span>
        </button>

        <button
          type="button"
          onClick={onZoomIn}
          className="p-1.5 rounded-xl bg-stone-100 dark:bg-white/5 hover:bg-stone-200 dark:hover:bg-white/10 transition"
          title={lang === 'ar' ? 'تكبير' : 'Zoom In'}
          aria-label={lang === 'ar' ? 'تكبير' : 'Zoom In'}
        >
          <ZoomIn className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onFitPage}
          className={`p-1.5 rounded-xl transition ${
            zoomMode === 'page'
              ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400'
              : 'bg-stone-100 dark:bg-white/5 hover:bg-stone-200 dark:hover:bg-white/10'
          }`}
          title={t.fitPage}
          aria-label={t.fitPage}
          aria-pressed={zoomMode === 'page'}
        >
          <Scan className="w-4 h-4" />
        </button>
      </div>
    </footer>
  );
};

export default StatusBar;
