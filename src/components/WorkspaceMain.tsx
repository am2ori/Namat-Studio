import { Suspense, lazy, type MouseEvent, type ReactNode } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import { PagesWhenOpen } from './PagesWhenOpen';
import type { PageContextMenuPayload } from './PdfPageWorkspace';
import { ThumbnailsSidebar } from './ThumbnailsSidebar';
import { ThumbEdits } from './PageThumb';
import { uiActions, useUiStore } from '../state/uiStore';
import type { DocumentSession } from '../hooks/useDocumentSession';
import type { usePageOperations } from '../hooks/usePageOperations';
import type { useSaveActions } from '../hooks/useSaveActions';
import type { useAnnotationActions } from '../hooks/useAnnotationActions';

const PageOrganizerView = lazy(() => import('./PageOrganizerView'));
const ToolsAndSaveView = lazy(() => import('./ToolsAndSaveView'));

function Loading(): ReactNode {
  return <div className="flex-1 flex items-center justify-center text-slate-400 text-sm font-bold">…</div>;
}

interface WorkspaceMainProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  session: DocumentSession;
  pageOps: ReturnType<typeof usePageOperations>;
  saveOps: ReturnType<typeof useSaveActions>;
  annotationOps: ReturnType<typeof useAnnotationActions>;
  defaultColor: string;
  onPageContextMenu?: (payload: PageContextMenuPayload) => void;
  onThumbnailContextMenu?: (e: MouseEvent, pageNumber: number) => void;
}

/**
 * The main area under the toolbars: the page organizer, or the reader (thumbnails sidebar + pages)
 * paired with a live-preview Tools & Export inspector drawer when the tools tab is active.
 */
export function WorkspaceMain({
  pdfDoc,
  session,
  pageOps,
  saveOps,
  annotationOps,
  defaultColor,
  onPageContextMenu,
  onThumbnailContextMenu,
}: WorkspaceMainProps) {
  const lang = useUiStore((s) => s.lang);
  const activeTab = useUiStore((s) => s.activeTab);
  const activeTool = useUiStore((s) => s.activeTool);
  const pageViewMode = useUiStore((s) => s.pageViewMode);
  const isViewOnlyLocked = useUiStore((s) => s.isViewOnlyLocked);
  const showThumbnailsSidebar = useUiStore((s) => s.showThumbnailsSidebar);
  const highlightFormFields = useUiStore((s) => s.highlightFormFields);
  const nightPaperMode = useUiStore((s) => s.nightPaperMode);
  const showSearchBar = useUiStore((s) => s.showSearchBar);
  const { setActiveTab, setActiveTool, setShowThumbnailsSidebar } = uiActions;

  const {
    thumbnails,
    requestThumbnail,
    cancelThumbnail,
    currentPage,
    totalPages,
    jumpToPage,
    annotations,
    formFields,
    selectedAnnotationId,
    watermark,
    pageNumbers,
    metadata,
  } = session;

  let content: ReactNode;
  if (activeTab === 'pages' && !isViewOnlyLocked) {
    content = (
      <Suspense fallback={<Loading />}>
        <PageOrganizerView
          thumbnails={thumbnails}
          requestThumbnail={requestThumbnail}
          cancelThumbnail={cancelThumbnail}
          currentPage={currentPage}
          onSelectPageToView={(page) => {
            jumpToPage(page);
            setActiveTab('read');
          }}
          onRotatePage={pageOps.handleRotatePage}
          onRotateAll={pageOps.handleRotateAllPages}
          onDeletePage={pageOps.handleDeletePage}
          onDuplicatePage={pageOps.handleDuplicatePage}
          onMovePage={pageOps.handleMovePage}
          onInsertBlankPage={pageOps.handleInsertBlankPage}
          onMergeFiles={pageOps.handleMergeFiles}
          onExtractSelectedPages={saveOps.handleExtractPages}
          lang={lang}
        />
      </Suspense>
    );
  } else {
    const reading = activeTab === 'read' || activeTab === 'tools' || isViewOnlyLocked;
    const showToolsDrawer = activeTab === 'tools' && !isViewOnlyLocked;
    content = (
      <>
        {showThumbnailsSidebar && (
          <ThumbnailsSidebar
            lang={lang}
            pdfDoc={pdfDoc}
            thumbnails={thumbnails}
            currentPage={currentPage}
            totalPages={totalPages}
            annotations={annotations}
            canMerge={!isViewOnlyLocked}
            requestThumbnail={requestThumbnail}
            cancelThumbnail={cancelThumbnail}
            onJumpToPage={jumpToPage}
            onRotatePage={pageOps.handleRotatePage}
            onMergeFiles={pageOps.handleMergeFiles}
            onThumbnailContextMenu={onThumbnailContextMenu}
            onClose={() => setShowThumbnailsSidebar(false)}
          />
        )}

        <main
          ref={session.mainViewportRef}
          tabIndex={0}
          aria-label={lang === 'ar' ? 'منطقة عرض المستند' : 'Document viewport'}
          className="flex-1 overflow-auto relative bg-stone-200/75 dark:bg-[#0B0C0F] flex flex-col min-w-0 focus:outline-none"
        >
          <PagesWhenOpen
            pdfDoc={pdfDoc}
            scrollContainerRef={session.mainViewportRef}
            currentPage={currentPage}
            totalPages={totalPages}
            pageViewMode={pageViewMode}
            scrollToPageSignal={session.scrollToPageSignal}
            onPageVisibleInScroll={session.setCurrentPage}
            onJumpToPage={jumpToPage}
            scale={session.scale}
            zoomAbout={session.zoomAbout}
            nightPaperMode={nightPaperMode}
            activeTool={reading ? 'hand' : activeTool}
            onResetToolToSelect={() => setActiveTool('select')}
            annotations={annotations}
            formFields={formFields}
            highlightFormFields={highlightFormFields}
            isViewOnlyLocked={isViewOnlyLocked}
            onUpdateFormField={annotationOps.handleUpdateFormField}
            selectedAnnotationId={reading ? null : selectedAnnotationId}
            canChooseMarks={!reading}
            onSelectAnnotation={(id) => {
              if (activeTab === 'edit' && !isViewOnlyLocked) {
                session.setSelectedAnnotationId(id);
              }
            }}
            onAddAnnotation={annotationOps.handleAddAnnotation}
            onUpdateAnnotation={annotationOps.handleUpdateAnnotation}
            onDeleteAnnotation={annotationOps.handleDeleteAnnotation}
            onDuplicateAnnotation={annotationOps.handleDuplicateAnnotation}
            watermark={watermark}
            pageNumbers={pageNumbers}
            defaultColor={defaultColor}
            // Closing the search ends it on the page; what was typed is there when it is opened again.
            searchQuery={showSearchBar ? session.searchQuery : ''}
            activeSearchMatch={showSearchBar ? session.activeSearchMatch : null}
            onPageContextMenu={onPageContextMenu}
            lang={lang}
          />
        </main>

        {showToolsDrawer && (
          <aside
            data-testid="tools-inspector-drawer"
            aria-label={lang === 'ar' ? 'أدوات وحفظ' : 'Tools & Export'}
            className="fixed inset-0 md:static md:inset-auto w-full md:w-[360px] lg:w-[380px] border-s border-stone-200 dark:border-white/10 bg-[#FAF9F6] dark:bg-[#14161D] flex flex-col shrink-0 z-40 md:z-20 shadow-2xl md:shadow-xl"
          >
            <div className="flex md:hidden items-center justify-between px-4 py-2.5 bg-[#111318] text-white border-b border-white/10 shrink-0 pt-safe">
              <span className="font-extrabold text-xs">
                {lang === 'ar' ? 'أدوات وحفظ ومشاركة المستند' : 'Document Tools, Save & Share'}
              </span>
              <button
                type="button"
                data-testid="close-mobile-tools-drawer"
                onClick={() => setActiveTab('read')}
                className="px-3 py-1 rounded-lg bg-[#E11D48] hover:bg-[#BE123C] text-white font-extrabold text-xs transition"
              >
                {lang === 'ar' ? 'العودة للمستند' : 'Back to PDF'}
              </button>
            </div>
            <Suspense fallback={<Loading />}>
              <ToolsAndSaveView
                drawer
                watermark={watermark}
                onChangeWatermark={session.setWatermark}
                pageNumbers={pageNumbers}
                onChangePageNumbers={session.setPageNumbers}
                metadata={metadata}
                onChangeMetadata={session.setMetadata}
                onSaveOverwrite={saveOps.handleSaveOverwriteOriginal}
                onSaveAs={saveOps.handleSaveAsNewFile}
                onExportPdf={saveOps.handleSaveAndDownloadPdf}
                onExportFlattened={saveOps.handleExportFlattenedPdf}
                onSharePdf={saveOps.handleSharePdf}
                onExportCurrentPagePng={saveOps.handleExportCurrentPagePng}
                onPrint={saveOps.handlePrintPdf}
                totalPages={totalPages}
                onExtractRange={saveOps.handleExtractRange}
                onProtectExport={saveOps.handleExportProtectedPdf}
                onCompress={saveOps.handleExportCompressedPdf}
                isExporting={saveOps.isExporting}
                lang={lang}
              />
            </Suspense>
          </aside>
        )}
      </>
    );
  }

  return (
    <ThumbEdits
      pdfDoc={pdfDoc}
      annotations={annotations}
      formFields={formFields}
      watermark={watermark}
      pageNumbers={pageNumbers}
    >
      <div className="flex-1 flex overflow-hidden relative">{content}</div>
    </ThumbEdits>
  );
}
