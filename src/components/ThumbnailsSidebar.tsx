import React, { useEffect, useMemo, useState } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import { FilePlus2, RotateCw, X } from 'lucide-react';
import { getTranslations } from '../i18n/translations';
import { AppLanguage, PdfAnnotation } from '../types/pdf';
import { LazyThumbFrame } from './LazyThumbFrame';
import { PageThumb } from './PageThumb';
import { OutlinePanel } from './OutlinePanel';
import { currentOutlineEntry, loadOutline, type OutlineEntry } from '../services/outline';

interface ThumbnailsSidebarProps {
  lang: AppLanguage;
  /** Used to read the document's own bookmarks. */
  pdfDoc?: pdfjsLib.PDFDocumentProxy | null;
  thumbnails: string[];
  currentPage: number;
  totalPages: number;
  annotations: PdfAnnotation[];
  /** False while the file is view-only: merging would modify it. */
  canMerge: boolean;
  requestThumbnail: (pageNumber: number) => void;
  cancelThumbnail: (pageNumber: number) => void;
  onJumpToPage: (pageNumber: number) => void;
  onRotatePage: (pageNumber: number, delta: 90 | -90) => void;
  onMergeFiles: (files: FileList) => void;
  onThumbnailContextMenu?: (e: React.MouseEvent, pageNumber: number) => void;
  onClose: () => void;
}

/** Page list on the side of the workspace: lazy thumbnails, annotation counts, rotate and merge. */
export const ThumbnailsSidebar: React.FC<ThumbnailsSidebarProps> = ({
  lang,
  pdfDoc,
  thumbnails,
  currentPage,
  totalPages,
  annotations,
  canMerge,
  requestThumbnail,
  cancelThumbnail,
  onJumpToPage,
  onRotatePage,
  onMergeFiles,
  onThumbnailContextMenu,
  onClose,
}) => {
  const t = getTranslations(lang);
  const [outline, setOutline] = useState<OutlineEntry[]>([]);
  const [showOutline, setShowOutline] = useState(false);

  useEffect(() => {
    let active = true;
    setOutline([]);
    setShowOutline(false);
    if (pdfDoc) {
      void loadOutline(pdfDoc).then((entries) => {
        if (active) setOutline(entries);
      });
    }
    return () => {
      active = false;
    };
  }, [pdfDoc]);

  const currentEntry = useMemo(() => currentOutlineEntry(outline, currentPage), [outline, currentPage]);
  const outlineVisible = showOutline && outline.length > 0;

  // One pass instead of filtering every annotation for every page.
  const annotationCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const a of annotations) counts.set(a.pageNumber, (counts.get(a.pageNumber) ?? 0) + 1);
    return counts;
  }, [annotations]);

  return (
    <>
      <div onClick={onClose} className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] z-30 lg:hidden" />

      <aside className="fixed lg:static top-0 start-0 bottom-0 w-60 sm:w-52 bg-white dark:bg-[#14161D] border-e border-stone-200 dark:border-white/10 flex flex-col z-40 lg:z-20 shadow-2xl lg:shadow-none shrink-0">
        <div className="p-2.5 border-b border-stone-200 dark:border-white/10 flex items-center justify-between">
          {outline.length > 0 ? (
            <div role="tablist" className="flex gap-1 text-xs font-extrabold">
              <button
                type="button"
                role="tab"
                aria-selected={!outlineVisible}
                onClick={() => setShowOutline(false)}
                className={`px-2 py-1 rounded-lg ${!outlineVisible ? 'bg-rose-50 text-[#E11D48] dark:bg-rose-950/35' : 'text-slate-500'}`}
              >
                {t.menuPages} ({totalPages})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={outlineVisible}
                onClick={() => setShowOutline(true)}
                className={`px-2 py-1 rounded-lg ${outlineVisible ? 'bg-rose-50 text-[#E11D48] dark:bg-rose-950/35' : 'text-slate-500'}`}
              >
                {lang === 'ar' ? 'الفهرس' : 'Outline'}
              </button>
            </div>
          ) : (
            <span className="text-xs font-extrabold text-[#111216] dark:text-slate-200">
              {t.menuPages} ({totalPages})
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق الشريط الجانبي' : 'Close sidebar'}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {outlineVisible && (
          <OutlinePanel
            entries={outline}
            current={currentEntry}
            onJumpToPage={(page) => {
              onJumpToPage(page);
              if (window.innerWidth < 1024) onClose();
            }}
          />
        )}

        <div
          tabIndex={0}
          role="group"
          aria-label={t.menuPages}
          data-testid="thumbnails-list"
          onKeyDown={(e) => {
            const next =
              e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowUp'
                ? currentPage +
                  (e.key === 'ArrowDown' || e.key === (lang === 'ar' ? 'ArrowLeft' : 'ArrowRight') ? 1 : -1)
                : e.key === 'Home'
                  ? 1
                  : e.key === 'End'
                    ? totalPages
                    : null;
            if (next === null) return;
            e.preventDefault();
            e.stopPropagation();
            const target = Math.min(totalPages, Math.max(1, next));
            if (target !== currentPage) onJumpToPage(target);
            document
              .querySelector(`[data-testid="thumbnail-page-${target}"]`)
              ?.scrollIntoView({ block: 'nearest' });
          }}
          className={`flex-1 overflow-y-auto p-2.5 space-y-2 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rose-400 ${outlineVisible ? 'hidden' : ''}`}
        >
          {thumbnails.map((thumb, idx) => {
            const pNum = idx + 1;
            const isCurrent = currentPage === pNum;
            const pageAnnsCount = annotationCounts.get(pNum) ?? 0;

            return (
              <div
                key={pNum}
                data-testid={`thumbnail-page-${pNum}`}
                onClick={() => {
                  onJumpToPage(pNum);
                  if (window.innerWidth < 1024) onClose();
                }}
                onContextMenu={(e) => {
                  if (!onThumbnailContextMenu) return;
                  e.preventDefault();
                  onThumbnailContextMenu(e, pNum);
                }}
                className={`group cursor-pointer rounded-xl p-1.5 border-2 transition ${
                  isCurrent
                    ? 'border-[#E11D48] bg-rose-50/60 dark:bg-rose-950/35'
                    : 'border-transparent hover:border-stone-300 dark:hover:border-white/15 bg-[#FAF9F6] dark:bg-white/[0.03]'
                }`}
              >
                <LazyThumbFrame
                  pageNumber={pNum}
                  hasThumb={!!thumb}
                  requestThumbnail={requestThumbnail}
                  cancelThumbnail={cancelThumbnail}
                  className="relative bg-white rounded-lg overflow-hidden shadow-sm flex items-center justify-center min-h-[96px]"
                >
                  {thumb ? (
                    <PageThumb
                      pageNumber={pNum}
                      src={thumb}
                      alt={`Page ${pNum}`}
                      className="w-full h-auto object-contain"
                    />
                  ) : (
                    <span className="text-[11px] text-slate-400">...</span>
                  )}
                  {pageAnnsCount > 0 && (
                    <span className="absolute top-1 start-1 px-1.5 py-0.5 rounded bg-[#E11D48] text-white text-[10px] font-extrabold shadow">
                      {pageAnnsCount}
                    </span>
                  )}
                </LazyThumbFrame>
                <div className="mt-1 flex items-center justify-between px-1">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    {t.pageLabel} {pNum}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRotatePage(pNum, 90);
                    }}
                    className="p-0.5 rounded hover:bg-stone-200 dark:hover:bg-white/10 text-slate-500 transition"
                    title={t.btnRotate}
                    aria-label={`${t.btnRotate} (${pNum})`}
                  >
                    <RotateCw className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {canMerge && !outlineVisible && (
          <div className="p-2 border-t border-stone-200 dark:border-white/10">
            <label className="w-full py-1.5 px-2.5 rounded-xl bg-stone-100 hover:bg-rose-50 dark:bg-white/5 dark:hover:bg-rose-950/30 text-rose-700 dark:text-rose-400 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition">
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'دمج ملف PDF' : 'Merge PDF'}</span>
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
          </div>
        )}
      </aside>
    </>
  );
};

export default ThumbnailsSidebar;
