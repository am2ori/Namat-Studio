import { Suspense, lazy, type ReactNode } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import { PdfPageWorkspace } from './PdfPageWorkspace';
import { ThumbnailsSidebar } from './ThumbnailsSidebar';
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
}

/**
 * The main area under the toolbars: the page organizer, the tools / save screen, or the reader
 * (thumbnails sidebar + pages), depending on the active tab.
 */
export function WorkspaceMain({
  pdfDoc,
  session,
  pageOps,
  saveOps,
  annotationOps,
  defaultColor,
}: WorkspaceMainProps) {
  const lang = useUiStore((s) => s.lang);
  const activeTab = useUiStore((s) => s.activeTab);
  const activeTool = useUiStore((s) => s.activeTool);
  const pageViewMode = useUiStore((s) => s.pageViewMode);
  const isViewOnlyLocked = useUiStore((s) => s.isViewOnlyLocked);
  const showThumbnailsSidebar = useUiStore((s) => s.showThumbnailsSidebar);
  const highlightFormFields = useUiStore((s) => s.highlightFormFields);
  const nightPaperMode = useUiStore((s) => s.nightPaperMode);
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
  } else if (activeTab === 'tools' && !isViewOnlyLocked) {
    content = (
      <Suspense fallback={<Loading />}>
        <ToolsAndSaveView
          watermark={watermark}
          onChangeWatermark={session.setWatermark}
          pageNumbers={pageNumbers}
          onChangePageNumbers={session.setPageNumbers}
          metadata={metadata}
          onChangeMetadata={session.setMetadata}
          onSaveOverwrite={saveOps.handleSaveOverwriteOriginal}
          onSaveAs={saveOps.handleSaveAsNewFile}
          onExportPdf={saveOps.handleSaveAndDownloadPdf}
          onExportCurrentPagePng={saveOps.handleExportCurrentPagePng}
          onPrint={saveOps.handlePrintPdf}
          isExporting={saveOps.isExporting}
          lang={lang}
        />
      </Suspense>
    );
  } else {
    const reading = activeTab === 'read' || isViewOnlyLocked;
    content = (
      <>
        {showThumbnailsSidebar && (
          <ThumbnailsSidebar
            lang={lang}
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
            onClose={() => setShowThumbnailsSidebar(false)}
          />
        )}

        <main
          ref={session.mainViewportRef}
          className="flex-1 overflow-auto relative bg-stone-200/75 dark:bg-[#0B0C0F] flex flex-col"
        >
          <PdfPageWorkspace
            pdfDoc={pdfDoc}
            currentPage={currentPage}
            totalPages={totalPages}
            pageViewMode={pageViewMode}
            scrollToPageSignal={session.scrollToPageSignal}
            onPageVisibleInScroll={session.setCurrentPage}
            scale={session.scale}
            nightPaperMode={nightPaperMode}
            activeTool={reading ? 'hand' : activeTool}
            onResetToolToSelect={() => setActiveTool('select')}
            annotations={annotations}
            formFields={formFields}
            highlightFormFields={highlightFormFields}
            isViewOnlyLocked={isViewOnlyLocked}
            onUpdateFormField={annotationOps.handleUpdateFormField}
            selectedAnnotationId={reading ? null : selectedAnnotationId}
            onSelectAnnotation={(id) => {
              if (activeTab !== 'read' && !isViewOnlyLocked) {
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
            lang={lang}
          />
        </main>
      </>
    );
  }

  return <div className="flex-1 flex overflow-hidden relative">{content}</div>;
}
