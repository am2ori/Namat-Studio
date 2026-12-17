import React, { Suspense, lazy, useEffect, useState, useCallback } from 'react';
import { useFitToWidth, useKeepPageInputInSync, useReleaseReplacedPdfDoc } from './hooks/useViewEffects';
import { PdfPageWorkspace } from './components/PdfPageWorkspace';
import { ThumbnailsSidebar } from './components/ThumbnailsSidebar';
import { DocumentTabsBar } from './components/DocumentTabsBar';
import { DropOverlay } from './components/DropOverlay';
import { HiddenFileInputs } from './components/HiddenFileInputs';
import { ToastPill } from './components/ToastPill';
import { WelcomeScreen } from './components/WelcomeScreen';
import { StatusBar } from './components/StatusBar';
import { AppMenuBar } from './components/AppMenuBar';
import { WorkspaceToolbar } from './components/WorkspaceToolbar';
import { FormFieldsBanner } from './components/FormFieldsBanner';
import { HelperBanner } from './components/HelperBanner';
import { SearchBar } from './components/SearchBar';
import { lazyModal } from './components/lazyModal';
import { UpdateBanner } from './components/UpdateBanner';
import {
  chooseFiles,
  closeActiveTab,
  createBlankDocument,
  loadSampleDocument,
  openFilesIntoTabs,
  openRecentFile,
} from './actions/documents';
import { installApp, toggleFullscreen } from './actions/app';
import { jumpToPage } from './actions/navigation';
import { refreshSearchMatches, runSearch } from './actions/search';
import { handleKeyDown, handleWheel } from './actions/shortcuts';
import {
  exportCurrentPagePng,
  printPdf,
  saveAsNewFile,
  saveModifiedCopy,
  saveOverwriteOriginal,
} from './actions/save';
import {
  addAnnotation,
  updateAnnotation,
  deleteAnnotation,
  duplicateAnnotation,
  undo as undoEdit,
  redo as redoEdit,
  quickInsert,
  updateFormField,
  clearAllFormFields,
  insertGraphic,
} from './actions/annotations';
import {
  rotatePage,
  rotateAllPages,
  deletePage,
  duplicatePage,
  movePage,
  insertBlankPage,
  mergeFiles,
  extractPages,
} from './actions/pageOperations';
import { computeFitScale, setViewportElement } from './state/viewport';
import {
  requestThumbnail as requestThumbnailNow,
  cancelThumbnail as cancelThumbnailNow,
} from './state/thumbnails';
import {
  clearRecentFiles,
  removeRecentFile,
  useRecentFiles,
} from './state/recentFiles';
import { useUiStore, setUi } from './state/uiStore';
import {
  useDocStore,
  useActiveDoc,
  setDoc,
  setView,
} from './state/documentStore';
import { pickImage } from './services/fileChooser';

// Heavy screens and dialogs are downloaded on first use (they are precached by the service worker,
// so they also work offline).
const SignatureModal = lazyModal(() => import('./components/SignatureModal'));
const StampModal = lazyModal(() => import('./components/StampModal'));
const InstallAppModal = lazyModal(() => import('./components/InstallAppModal'));
const PageTextModal = lazyModal(() => import('./components/PageTextModal'));
const PresentationModeModal = lazyModal(() => import('./components/PresentationModeModal'));
const AboutVersionModal = lazyModal(() => import('./components/AboutVersionModal'));
const PageOrganizerView = lazy(() => import('./components/PageOrganizerView'));
const ToolsAndSaveView = lazy(() => import('./components/ToolsAndSaveView'));

export function App() {
  // Everything that depends on the environment (dialogs, saving, printing, files opened from outside).

  // The open documents and what is shown of the active one live in the document store (src/state/documentStore.ts)
  const currentPage = useActiveDoc('currentPage');
  const totalPages = useActiveDoc('totalPages');
  const annotations = useActiveDoc('annotations');
  const formFields = useActiveDoc('formFields');
  const undoStack = useActiveDoc('undoStack');
  const redoStack = useActiveDoc('redoStack');
  const watermark = useActiveDoc('watermark');
  const pageNumbers = useActiveDoc('pageNumbers');
  const metadata = useActiveDoc('metadata');
  const pdfDoc = useDocStore((s) => s.pdfDoc);
  const basePageWidth = useDocStore((s) => s.basePageWidth);
  const scale = useDocStore((s) => s.scale);
  const isAutoFit = useDocStore((s) => s.isAutoFit);
  const thumbnails = useDocStore((s) => s.thumbnails);
  const thumbnailEpoch = useDocStore((s) => s.thumbnailEpoch);
  const pagesTextMap = useDocStore((s) => s.pagesTextMap);
  const searchQuery = useDocStore((s) => s.searchQuery);
  const searchMatches = useDocStore((s) => s.searchMatches);
  const selectedAnnotationId = useDocStore((s) => s.selectedAnnotationId);
  const pageInputText = useDocStore((s) => s.pageInputText);
  const scrollToPageSignal = useDocStore((s) => s.scrollToPageSignal);

  // What the screen shows and how it is set up lives in the UI store (src/state/uiStore.ts)
  const lang = useUiStore((s) => s.lang);
  const pageViewMode = useUiStore((s) => s.pageViewMode);
  const openMenuId = useUiStore((s) => s.openMenuId);
  const activeTab = useUiStore((s) => s.activeTab);
  const activeTool = useUiStore((s) => s.activeTool);
  const isViewOnlyLocked = useUiStore((s) => s.isViewOnlyLocked);
  const showThumbnailsSidebar = useUiStore((s) => s.showThumbnailsSidebar);
  const showSearchBar = useUiStore((s) => s.showSearchBar);
  const highlightFormFields = useUiStore((s) => s.highlightFormFields);
  const darkMode = useUiStore((s) => s.darkMode);
  const nightPaperMode = useUiStore((s) => s.nightPaperMode);
  const isPresentationOpen = useUiStore((s) => s.isPresentationOpen);
  const isFullscreen = useUiStore((s) => s.isFullscreen);
  const isAboutModalOpen = useUiStore((s) => s.isAboutModalOpen);
  const isSignatureModalOpen = useUiStore((s) => s.isSignatureModalOpen);
  const isStampModalOpen = useUiStore((s) => s.isStampModalOpen);
  const isInstallModalOpen = useUiStore((s) => s.isInstallModalOpen);
  const isPageTextModalOpen = useUiStore((s) => s.isPageTextModalOpen);
  const isExporting = useUiStore((s) => s.isExporting);
  const isOffline = useUiStore((s) => s.isOffline);
  const deferredInstallPrompt = useUiStore((s) => s.deferredInstallPrompt);

  // Programmatic scroll signal for continuous mode

  const recentFiles = useRecentFiles((r) => r.files);

  // Native Desktop Menus & Save Options Dropdowns

  // Presentation / Slideshow & Fullscreen & About Modal state

  // Multi-Document Tabs State

  // Active Document Live State

  // UI & Navigation state
  const [defaultColor] = useState<string>('#1d4ed8');

  // Modals state

  // Search state

  // Native Interactive Form Fields (AcroForm) + Custom Annotations + Undo/Redo History

  // Document-level enhancements for active document

  useKeepPageInputInSync();
  useFitToWidth();
  useReleaseReplacedPdfDoc();

  // Close top menus when clicking outside
  useEffect(() => {
    if (!openMenuId) return;
    const closeMenu = () => setUi.openMenuId(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, [openMenuId]);

  // a new epoch means a new queue: hand out new callbacks so mounted frames re-request
  const requestThumbnail = useCallback(
    (pageNumber: number) => requestThumbnailNow(pageNumber),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [thumbnailEpoch]
  );
  const cancelThumbnail = useCallback(
    (pageNumber: number) => cancelThumbnailNow(pageNumber),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [thumbnailEpoch]
  );

  // Keyboard shortcuts and Ctrl + wheel zoom (the handlers read the stores when they run, so the
  // listeners are added once)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => handleKeyDown(e, chooseFiles);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('wheel', handleWheel);
    };
  }, []);

  // The text index fills in progressively on long documents: keep the visible matches in step with it
  useEffect(() => {
    refreshSearchMatches();
  }, [pagesTextMap]);

  const getToolHelperText = (): string | null => {
    if (!pdfDoc || isViewOnlyLocked) return null;
    if (activeTab !== 'edit' && activeTool === 'hand') return null;
    if (lang === 'en') {
      switch (activeTool) {
        case 'text':
          return 'Click anywhere on the page to type directly';
        case 'highlight':
          return 'Drag across text to highlight';
        case 'pen':
          return 'Draw freely on the page';
        case 'whiteout':
          return 'Drag over old text to cover it with whiteout';
        case 'note':
          return 'Click anywhere on the page to place a sticky note';
        case 'rect':
        case 'circle':
        case 'arrow':
          return 'Drag on the page to draw the shape';
        default:
          return null;
      }
    }
    switch (activeTool) {
      case 'text':
        return 'اضغط في أي مكان على الورقة للكتابة المباشرة فوراً';
      case 'highlight':
        return 'اسحب فوق السطور لتظليلها باللون الأصفر';
      case 'pen':
        return 'ارسم بحرية فوق الورقة بإصبعك أو بالماوس';
      case 'whiteout':
        return 'اسحب فوق أي كلمة قديمة لتغطيتها باللون الأبيض';
      case 'note':
        return 'اضغط في أي مكان على الورقة لإضافة ملاحظة صفراء';
      case 'rect':
      case 'circle':
      case 'arrow':
        return 'اسحب على الورقة لرسم الشكل أو اضغط لإضافته';
      default:
        return null;
    }
  };

  const helperBannerText = getToolHelperText();
  const currentPageFormFieldsCount = formFields.filter((f) => f.pageNumber === currentPage).length;

  return (
    <div
      translate="no"
      onDragOver={(e) => {
        e.preventDefault();
        setUi.isDraggingFileOver(true);
      }}
      onDragLeave={() => setUi.isDraggingFileOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setUi.isDraggingFileOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          openFilesIntoTabs(e.dataTransfer.files);
        }
      }}
      className="notranslate h-[100dvh] w-screen flex flex-col bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden select-none"
    >
      <HiddenFileInputs />
      <DropOverlay />
      <ToastPill />

      <AppMenuBar
        lang={lang}
        hasDocument={!!pdfDoc}
        isViewOnlyLocked={isViewOnlyLocked}
        recentFiles={recentFiles}
        pageViewMode={pageViewMode}
        isFullscreen={isFullscreen}
        darkMode={darkMode}
        openMenuId={openMenuId}
        setOpenMenuId={setUi.openMenuId}
        actions={{
          openFile: chooseFiles,
          createBlank: createBlankDocument,
          loadSample: loadSampleDocument,
          saveOverwrite: saveOverwriteOriginal,
          saveAs: saveAsNewFile,
          saveCopy: saveModifiedCopy,
          exportPagePng: exportCurrentPagePng,
          print: printPdf,
          openRecent: openRecentFile,
          clearRecent: clearRecentFiles,
          closeActiveTab,
          setViewMode: setUi.pageViewMode,
          startSlideshow: () => setUi.isPresentationOpen(true),
          toggleFullscreen: toggleFullscreen,
          toggleSidebar: () => setUi.showThumbnailsSidebar((s) => !s),
          toggleNightPaper: () => setUi.nightPaperMode((n) => !n),
          useTool: (tool) => {
            setUi.activeTab('edit');
            setUi.activeTool(tool);
          },
          openSignature: () => setUi.isSignatureModalOpen(true),
          openStamp: () => setUi.isStampModalOpen(true),
          openAbout: () => setUi.isAboutModalOpen(true),
          openInstall: () => setUi.isInstallModalOpen(true),
          toggleLanguage: () => setUi.lang((prev) => (prev === 'ar' ? 'en' : 'ar')),
          toggleDarkMode: () => setUi.darkMode((d) => !d),
        }}
      />

      {/* ==================== 2. MULTI-DOCUMENT TABS BAR ==================== */}
      <DocumentTabsBar />

      {/* ==================== 3. WELCOME SCREEN (WITH RECENT FILES LIST & COPYRIGHT FOOTER) ==================== */}
      {!pdfDoc ? (
        <WelcomeScreen
          lang={lang}
          recentFiles={recentFiles}
          onOpenFilePicker={chooseFiles}
          onCreateBlankPdf={createBlankDocument}
          onLoadSample={loadSampleDocument}
          onOpenRecent={openRecentFile}
          onRemoveRecent={removeRecentFile}
          onClearRecent={clearRecentFiles}
          onOpenInstall={() => setUi.isInstallModalOpen(true)}
          onOpenAbout={() => setUi.isAboutModalOpen(true)}
        />
      ) : (
        <>
          <WorkspaceToolbar
            lang={lang}
            activeTab={activeTab}
            activeTool={activeTool}
            pageViewMode={pageViewMode}
            isViewOnlyLocked={isViewOnlyLocked}
            showSearchBar={showSearchBar}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            isExporting={isExporting}
            openMenuId={openMenuId}
            setOpenMenuId={setUi.openMenuId}
            actions={{
              setActiveTab: setUi.activeTab,
              setActiveTool: setUi.activeTool,
              setViewMode: setUi.pageViewMode,
              fillAnywhere: () => {
                setUi.activeTab('edit');
                setUi.activeTool('text');
              },
              toggleSearch: () => setUi.showSearchBar((s) => !s),
              openPageText: () => setUi.isPageTextModalOpen(true),
              rotateCurrentPage: () => rotatePage(currentPage, 90),
              print: printPdf,
              openSignature: () => setUi.isSignatureModalOpen(true),
              openStamp: () => setUi.isStampModalOpen(true),
              quickInsert: quickInsert,
              pickImage,
              undo: undoEdit,
              redo: redoEdit,
              startSlideshow: () => setUi.isPresentationOpen(true),
              toggleViewOnlyLock: () => {
                const nextLocked = !isViewOnlyLocked;
                setUi.isViewOnlyLocked(nextLocked);
                if (nextLocked) {
                  setUi.activeTab('read');
                  setView.selectedAnnotationId(null);
                }
              },
              openFile: chooseFiles,
              saveOverwrite: saveOverwriteOriginal,
              saveAs: saveAsNewFile,
              saveCopy: saveModifiedCopy,
              exportPagePng: exportCurrentPagePng,
            }}
          />

          {/* ==================== INTERACTIVE ACROFORM FIELDS BANNER ==================== */}
          {formFields.length > 0 && (activeTab === 'read' || activeTab === 'edit') && (
            <FormFieldsBanner
              lang={lang}
              fieldCount={formFields.length}
              currentPageFieldCount={currentPageFormFieldsCount}
              highlightFields={highlightFormFields}
              onToggleHighlight={() => setUi.highlightFormFields(!highlightFormFields)}
              canClear={!isViewOnlyLocked}
              onClearAll={clearAllFormFields}
            />
          )}

          {/* ==================== HELPER INSTRUCTION BAR ==================== */}
          {helperBannerText && (
            <HelperBanner lang={lang} text={helperBannerText} onCancel={() => setUi.activeTool('select')} />
          )}

          {/* ==================== SEARCH BAR DROPDOWN ==================== */}
          {showSearchBar && (
            <SearchBar
              lang={lang}
              query={searchQuery}
              matches={searchMatches}
              currentPage={currentPage}
              onQueryChange={runSearch}
              onJumpToPage={jumpToPage}
              onClose={() => setUi.showSearchBar(false)}
            />
          )}

          {/* ==================== MAIN WORKSPACE AREA ==================== */}
          <div className="flex-1 flex overflow-hidden relative">
            {activeTab === 'pages' && !isViewOnlyLocked ? (
              <Suspense
                fallback={
                  <div className="flex-1 flex items-center justify-center text-slate-400 text-sm font-bold">…</div>
                }
              >
                <PageOrganizerView
                  thumbnails={thumbnails}
                  requestThumbnail={requestThumbnail}
                  cancelThumbnail={cancelThumbnail}
                  currentPage={currentPage}
                  onSelectPageToView={(page) => {
                    jumpToPage(page);
                    setUi.activeTab('read');
                  }}
                  onRotatePage={rotatePage}
                  onRotateAll={rotateAllPages}
                  onDeletePage={deletePage}
                  onDuplicatePage={duplicatePage}
                  onMovePage={movePage}
                  onInsertBlankPage={insertBlankPage}
                  onMergeFiles={mergeFiles}
                  onExtractSelectedPages={extractPages}
                  lang={lang}
                />
              </Suspense>
            ) : activeTab === 'tools' && !isViewOnlyLocked ? (
              <Suspense
                fallback={
                  <div className="flex-1 flex items-center justify-center text-slate-400 text-sm font-bold">…</div>
                }
              >
                <ToolsAndSaveView
                  watermark={watermark}
                  onChangeWatermark={setDoc.watermark}
                  pageNumbers={pageNumbers}
                  onChangePageNumbers={setDoc.pageNumbers}
                  metadata={metadata}
                  onChangeMetadata={setDoc.metadata}
                  onSaveOverwrite={saveOverwriteOriginal}
                  onSaveAs={saveAsNewFile}
                  onExportPdf={saveModifiedCopy}
                  onExportCurrentPagePng={exportCurrentPagePng}
                  onPrint={printPdf}
                  isExporting={isExporting}
                  lang={lang}
                />
              </Suspense>
            ) : (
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
                    onRotatePage={rotatePage}
                    onMergeFiles={mergeFiles}
                    onClose={() => setUi.showThumbnailsSidebar(false)}
                  />
                )}

                <main
                  ref={setViewportElement}
                  className="flex-1 overflow-auto relative bg-slate-200/80 dark:bg-slate-950 flex flex-col"
                >
                  <PdfPageWorkspace
                    pdfDoc={pdfDoc}
                    currentPage={currentPage}
                    totalPages={totalPages}
                    pageViewMode={pageViewMode}
                    scrollToPageSignal={scrollToPageSignal}
                    onPageVisibleInScroll={(visiblePage) => {
                      setDoc.currentPage(visiblePage);
                    }}
                    scale={scale}
                    nightPaperMode={nightPaperMode}
                    activeTool={
                      activeTab === 'read' || isViewOnlyLocked ? 'hand' : activeTool
                    }
                    onResetToolToSelect={() => setUi.activeTool('select')}
                    annotations={annotations}
                    formFields={formFields}
                    highlightFormFields={highlightFormFields}
                    isViewOnlyLocked={isViewOnlyLocked}
                    onUpdateFormField={updateFormField}
                    selectedAnnotationId={
                      activeTab === 'read' || isViewOnlyLocked ? null : selectedAnnotationId
                    }
                    onSelectAnnotation={(id) => {
                      if (activeTab !== 'read' && !isViewOnlyLocked) {
                        setView.selectedAnnotationId(id);
                      }
                    }}
                    onAddAnnotation={addAnnotation}
                    onUpdateAnnotation={updateAnnotation}
                    onDeleteAnnotation={deleteAnnotation}
                    onDuplicateAnnotation={duplicateAnnotation}
                    watermark={watermark}
                    pageNumbers={pageNumbers}
                    defaultColor={defaultColor}
                    lang={lang}
                  />
                </main>
              </>
            )}
          </div>

          {/* ==================== 5. FLEXIBLE BOTTOM NAVIGATION, PAGE JUMPER, SLIDER & ZOOM BAR ==================== */}
          {(activeTab === 'read' || activeTab === 'edit' || isViewOnlyLocked) && (
            <StatusBar
              lang={lang}
              currentPage={currentPage}
              totalPages={totalPages}
              pageInputText={pageInputText}
              onPageInputTextChange={setView.pageInputText}
              onJumpToPage={jumpToPage}
              sidebarOpen={showThumbnailsSidebar}
              onToggleSidebar={() => setUi.showThumbnailsSidebar(!showThumbnailsSidebar)}
              onOpenAbout={() => setUi.isAboutModalOpen(true)}
              onStartPresentation={() => setUi.isPresentationOpen(true)}
              scale={scale}
              isAutoFit={isAutoFit}
              onZoomOut={() => {
                setView.isAutoFit(false);
                setView.scale((s) => Math.max(0.35, +(s - 0.12).toFixed(2)));
              }}
              onZoomIn={() => {
                setView.isAutoFit(false);
                setView.scale((s) => Math.min(2.6, +(s + 0.12).toFixed(2)));
              }}
              onFitWidth={() => {
                setView.isAutoFit(true);
                setView.scale(computeFitScale(basePageWidth, pageViewMode));
              }}
            />
          )}
        </>
      )}

      <UpdateBanner />

      {/* ==================== 6. MODALS ==================== */}
      {pdfDoc && (
        <PresentationModeModal
          isOpen={isPresentationOpen}
          onClose={() => setUi.isPresentationOpen(false)}
          pdfDoc={pdfDoc}
          currentPage={currentPage}
          totalPages={totalPages}
          onChangePage={(p) => jumpToPage(p)}
          annotations={annotations}
          formFields={formFields}
          thumbnails={thumbnails}
          requestThumbnail={requestThumbnail}
          cancelThumbnail={cancelThumbnail}
          lang={lang}
        />
      )}

      <SignatureModal
        isOpen={isSignatureModalOpen}
        onClose={() => setUi.isSignatureModalOpen(false)}
        onSelectSignature={(dataUrl) =>
          insertGraphic('signature', dataUrl, 0.3, 0.11)
        }
        lang={lang}
      />

      <StampModal
        isOpen={isStampModalOpen}
        onClose={() => setUi.isStampModalOpen(false)}
        onSelectStamp={(dataUrl) => insertGraphic('stamp', dataUrl, 0.3, 0.11)}
        lang={lang}
      />

      <InstallAppModal
        isOpen={isInstallModalOpen}
        onClose={() => setUi.isInstallModalOpen(false)}
        canInstallNatively={Boolean(deferredInstallPrompt)}
        onTriggerNativeInstall={installApp}
        isOffline={isOffline}
        lang={lang}
      />

      <PageTextModal
        isOpen={isPageTextModalOpen}
        onClose={() => setUi.isPageTextModalOpen(false)}
        currentPage={currentPage}
        totalPages={totalPages}
        currentPageText={pagesTextMap.get(currentPage) || ''}
        allPagesTextMap={pagesTextMap}
        lang={lang}
      />

      <AboutVersionModal
        isOpen={isAboutModalOpen}
        onClose={() => setUi.isAboutModalOpen(false)}
        lang={lang}
      />
    </div>
  );
}

export default App;
