import React, { Suspense, lazy, useState, useRef } from 'react';
import { PdfPageWorkspace } from './components/PdfPageWorkspace';
import { ThumbnailsSidebar } from './components/ThumbnailsSidebar';
import { DocumentTabsBar } from './components/DocumentTabsBar';
import { WelcomeScreen } from './components/WelcomeScreen';
import { StatusBar } from './components/StatusBar';
import { AppMenuBar } from './components/AppMenuBar';
import { WorkspaceToolbar } from './components/WorkspaceToolbar';
import { FormFieldsBanner } from './components/FormFieldsBanner';
import { HelperBanner } from './components/HelperBanner';
import { SearchBar } from './components/SearchBar';
import { lazyModal } from './components/lazyModal';
import { UpdateBanner } from './components/UpdateBanner';
import { canRedo, canUndo } from './state/history';
import { ToastHost, DropOverlay } from './components/ToastHost';
import { toggleFullscreen, triggerNativeInstall, uiActions, useUiStore } from './state/uiStore';
import { useUiEffects } from './state/useUiEffects';
import { toolHintText } from './services/toolHints';
import { useSaveActions } from './hooks/useSaveActions';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { usePageOperations } from './hooks/usePageOperations';
import { useAnnotationActions } from './hooks/useAnnotationActions';
import { useDocumentSession } from './hooks/useDocumentSession';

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
  useUiEffects();

  // Interface state lives in the UI store (see src/state/uiStore.ts).
  const lang = useUiStore((s) => s.lang);
  const pageViewMode = useUiStore((s) => s.pageViewMode);
  const openMenuId = useUiStore((s) => s.openMenuId);
  const isPresentationOpen = useUiStore((s) => s.isPresentationOpen);
  const isFullscreen = useUiStore((s) => s.isFullscreen);
  const isAboutModalOpen = useUiStore((s) => s.isAboutModalOpen);
  const isSignatureModalOpen = useUiStore((s) => s.isSignatureModalOpen);
  const isStampModalOpen = useUiStore((s) => s.isStampModalOpen);
  const isInstallModalOpen = useUiStore((s) => s.isInstallModalOpen);
  const isPageTextModalOpen = useUiStore((s) => s.isPageTextModalOpen);
  const deferredInstallPrompt = useUiStore((s) => s.deferredInstallPrompt);
  const isOffline = useUiStore((s) => s.isOffline);
  const activeTab = useUiStore((s) => s.activeTab);
  const activeTool = useUiStore((s) => s.activeTool);
  const isViewOnlyLocked = useUiStore((s) => s.isViewOnlyLocked);
  const showThumbnailsSidebar = useUiStore((s) => s.showThumbnailsSidebar);
  const showSearchBar = useUiStore((s) => s.showSearchBar);
  const highlightFormFields = useUiStore((s) => s.highlightFormFields);
  const darkMode = useUiStore((s) => s.darkMode);
  const nightPaperMode = useUiStore((s) => s.nightPaperMode);
  const {
    setLang,
    setPageViewMode,
    setOpenMenuId,
    setIsPresentationOpen,
    setIsAboutModalOpen,
    setIsSignatureModalOpen,
    setIsStampModalOpen,
    setIsInstallModalOpen,
    setIsPageTextModalOpen,
    setActiveTab,
    setActiveTool,
    setIsViewOnlyLocked,
    setShowThumbnailsSidebar,
    setShowSearchBar,
    setHighlightFormFields,
    setDarkMode,
    setNightPaperMode,
    setIsDraggingFileOver,
  } = uiActions;

  const {
    openDocs,
    activeDocId,
    unsavedTabIds,
    handleSwitchDocumentTab,
    handleCloseDocumentTab,
    cycleDocumentTab,
    markActiveTabSaved,
    newTabFileInputRef,
    handleTriggerOpenFilePicker,
    handleOpenFilesIntoTabs,
    handleOpenRecentFile,
    handleCreateBlankPdf,
    handleLoadSampleDocument,
    reloadCurrentTabBytes,
    fileName,
    setFileName,
    desktopFilePath,
    fileHandle,
    setFileHandle,
    pdfBytes,
    pdfDoc,
    currentPage,
    setCurrentPage,
    totalPages,
    useVectorFontEngine,
    pageInputText,
    setPageInputText,
    scrollToPageSignal,
    jumpToPage,
    formFields,
    setFormFields,
    annotations,
    setAnnotations,
    history,
    setHistory,
    selectedAnnotationId,
    setSelectedAnnotationId,
    watermark,
    setWatermark,
    pageNumbers,
    setPageNumbers,
    metadata,
    setMetadata,
    thumbnails,
    pagesTextMap,
    requestThumbnail,
    cancelThumbnail,
    recentFiles,
    removeRecent,
    clearRecent,
    searchQuery,
    searchMatches,
    searchFocusRequest,
    runSearch,
    requestSearchFocus,
    mainViewportRef,
    scale,
    isAutoFit,
    zoomBy,
    fitWidth,
  } = useDocumentSession();

  const [defaultColor] = useState<string>('#1d4ed8');
  const imageUploadInputRef = useRef<HTMLInputElement | null>(null);

  const {
    recordHistory,
    handleUpdateFormField,
    handleClearAllFormFields,
    handleAddAnnotation,
    handleUpdateAnnotation,
    handleDeleteAnnotation,
    handleDuplicateAnnotation,
    handleUndo,
    handleRedo,
    handleQuickInsertSymbolOrDate,
    insertGraphicOnCurrentPage,
    handleUploadImageAnnotation,
  } = useAnnotationActions({
    pdfBytes,
    pdfDoc,
    annotations,
    formFields,
    history,
    selectedAnnotationId,
    currentPage,
    lang,
    setAnnotations,
    setFormFields,
    setHistory,
    setSelectedAnnotationId,
    reloadCurrentTabBytes,
  });

  const {
    isExporting,
    handleSaveOverwriteOriginal,
    handleSaveAsNewFile,
    handleSaveAndDownloadPdf,
    handleExtractPages,
    handleExportCurrentPagePng,
    handlePrintPdf,
  } = useSaveActions({
    pdfBytes,
    pdfDoc,
    annotations,
    formFields,
    watermark,
    pageNumbers,
    metadata,
    fileName,
    desktopFilePath,
    fileHandle,
    currentPage,
    totalPages,
    lang,
    setFileName,
    setFileHandle,
    markActiveTabSaved,
  });

  useKeyboardShortcuts({
    context: { lang, hasDocument: !!pdfDoc, currentPage, totalPages, hasSelectedAnnotation: !!selectedAnnotationId },
    paused: isPresentationOpen,
    zoomByWheel: (direction) => zoomBy(direction * 0.1),
    run: (command) => {
      switch (command.type) {
        case 'present':
          if (command.fromStart) jumpToPage(1);
          setIsPresentationOpen(true);
          break;
        case 'fullscreen':
          toggleFullscreen();
          break;
        case 'save':
          void handleSaveOverwriteOriginal();
          break;
        case 'saveAs':
          void handleSaveAsNewFile();
          break;
        case 'open':
          void handleTriggerOpenFilePicker();
          break;
        case 'find':
          setShowSearchBar(true);
          requestSearchFocus();
          break;
        case 'print':
          void handlePrintPdf();
          break;
        case 'fitWidth':
          fitWidth();
          break;
        case 'zoom':
          zoomBy(command.direction * 0.12);
          break;
        case 'closeTab':
          void handleCloseDocumentTab(null, activeDocId);
          break;
        case 'cycleTab':
          cycleDocumentTab(command.direction);
          break;
        case 'deleteSelected':
          if (selectedAnnotationId) handleDeleteAnnotation(selectedAnnotationId);
          break;
        case 'undo':
          void handleUndo();
          break;
        case 'redo':
          void handleRedo();
          break;
        case 'goToPage':
          jumpToPage(command.page);
          break;
      }
    },
  });

  const {
    handleRotatePage,
    handleRotateAllPages,
    handleDeletePage,
    handleDuplicatePage,
    handleMovePage,
    handleInsertBlankPage,
    handleMergeFiles,
  } = usePageOperations({
    pdfBytes,
    annotations,
    formFields,
    totalPages,
    lang,
    useVectorFontEngine,
    setAnnotations,
    setFormFields,
    reloadCurrentTabBytes,
    recordHistory,
    jumpToPage,
  });

  const helperBannerText =
    !pdfDoc || isViewOnlyLocked || (activeTab !== 'edit' && activeTool === 'hand')
      ? null
      : toolHintText(lang, activeTool);
  const currentPageFormFieldsCount = formFields.filter((f) => f.pageNumber === currentPage).length;

  return (
    <div
      translate="no"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFileOver(true);
      }}
      onDragLeave={() => setIsDraggingFileOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFileOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          handleOpenFilesIntoTabs(e.dataTransfer.files);
        }
      }}
      className="notranslate h-[100dvh] w-screen flex flex-col bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden select-none"
    >
      {/* Hidden inputs */}
      <input
        ref={imageUploadInputRef}
        type="file"
        accept="image/*"
        onChange={handleUploadImageAnnotation}
        className="hidden"
      />
      <input
        ref={newTabFileInputRef}
        type="file"
        accept="application/pdf"
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleOpenFilesIntoTabs(e.target.files);
          }
          e.target.value = '';
        }}
        className="hidden"
      />

      <DropOverlay />
      <ToastHost />

      <AppMenuBar
        lang={lang}
        hasDocument={!!pdfDoc}
        isViewOnlyLocked={isViewOnlyLocked}
        recentFiles={recentFiles}
        pageViewMode={pageViewMode}
        isFullscreen={isFullscreen}
        darkMode={darkMode}
        openMenuId={openMenuId}
        setOpenMenuId={setOpenMenuId}
        actions={{
          openFile: handleTriggerOpenFilePicker,
          createBlank: handleCreateBlankPdf,
          loadSample: handleLoadSampleDocument,
          saveOverwrite: handleSaveOverwriteOriginal,
          saveAs: handleSaveAsNewFile,
          saveCopy: handleSaveAndDownloadPdf,
          exportPagePng: handleExportCurrentPagePng,
          print: handlePrintPdf,
          openRecent: handleOpenRecentFile,
          clearRecent,
          closeActiveTab: () => handleCloseDocumentTab(null, activeDocId),
          setViewMode: setPageViewMode,
          startSlideshow: () => setIsPresentationOpen(true),
          toggleFullscreen,
          toggleSidebar: () => setShowThumbnailsSidebar((s) => !s),
          toggleNightPaper: () => setNightPaperMode((n) => !n),
          useTool: (tool) => {
            setActiveTab('edit');
            setActiveTool(tool);
          },
          openSignature: () => setIsSignatureModalOpen(true),
          openStamp: () => setIsStampModalOpen(true),
          openAbout: () => setIsAboutModalOpen(true),
          openInstall: () => setIsInstallModalOpen(true),
          toggleLanguage: () => setLang((prev) => (prev === 'ar' ? 'en' : 'ar')),
          toggleDarkMode: () => setDarkMode((d) => !d),
        }}
      />

      {/* ==================== 2. MULTI-DOCUMENT TABS BAR ==================== */}
      <DocumentTabsBar
        lang={lang}
        docs={openDocs}
        activeDocId={activeDocId}
        unsavedTabIds={unsavedTabIds}
        onSwitch={handleSwitchDocumentTab}
        onClose={handleCloseDocumentTab}
        onOpenNew={handleTriggerOpenFilePicker}
      />

      {/* ==================== 3. WELCOME SCREEN (WITH RECENT FILES LIST & COPYRIGHT FOOTER) ==================== */}
      {!pdfDoc ? (
        <WelcomeScreen
          lang={lang}
          recentFiles={recentFiles}
          onOpenFilePicker={handleTriggerOpenFilePicker}
          onCreateBlankPdf={handleCreateBlankPdf}
          onLoadSample={handleLoadSampleDocument}
          onOpenRecent={handleOpenRecentFile}
          onRemoveRecent={removeRecent}
          onClearRecent={clearRecent}
          onOpenInstall={() => setIsInstallModalOpen(true)}
          onOpenAbout={() => setIsAboutModalOpen(true)}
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
            canUndo={canUndo(history)}
            canRedo={canRedo(history)}
            isExporting={isExporting}
            openMenuId={openMenuId}
            setOpenMenuId={setOpenMenuId}
            actions={{
              setActiveTab,
              setActiveTool,
              setViewMode: setPageViewMode,
              fillAnywhere: () => {
                setActiveTab('edit');
                setActiveTool('text');
              },
              toggleSearch: () => setShowSearchBar((s) => !s),
              openPageText: () => setIsPageTextModalOpen(true),
              rotateCurrentPage: () => handleRotatePage(currentPage, 90),
              print: handlePrintPdf,
              openSignature: () => setIsSignatureModalOpen(true),
              openStamp: () => setIsStampModalOpen(true),
              quickInsert: handleQuickInsertSymbolOrDate,
              pickImage: () => imageUploadInputRef.current?.click(),
              undo: handleUndo,
              redo: handleRedo,
              startSlideshow: () => setIsPresentationOpen(true),
              toggleViewOnlyLock: () => {
                const nextLocked = !isViewOnlyLocked;
                setIsViewOnlyLocked(nextLocked);
                if (nextLocked) {
                  setActiveTab('read');
                  setSelectedAnnotationId(null);
                }
              },
              openFile: handleTriggerOpenFilePicker,
              saveOverwrite: handleSaveOverwriteOriginal,
              saveAs: handleSaveAsNewFile,
              saveCopy: handleSaveAndDownloadPdf,
              exportPagePng: handleExportCurrentPagePng,
            }}
          />

          {/* ==================== INTERACTIVE ACROFORM FIELDS BANNER ==================== */}
          {formFields.length > 0 && (activeTab === 'read' || activeTab === 'edit') && (
            <FormFieldsBanner
              lang={lang}
              fieldCount={formFields.length}
              currentPageFieldCount={currentPageFormFieldsCount}
              highlightFields={highlightFormFields}
              onToggleHighlight={() => setHighlightFormFields(!highlightFormFields)}
              canClear={!isViewOnlyLocked}
              onClearAll={handleClearAllFormFields}
            />
          )}

          {/* ==================== HELPER INSTRUCTION BAR ==================== */}
          {helperBannerText && (
            <HelperBanner lang={lang} text={helperBannerText} onCancel={() => setActiveTool('select')} />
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
              onClose={() => setShowSearchBar(false)}
              focusRequest={searchFocusRequest}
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
                    setActiveTab('read');
                  }}
                  onRotatePage={handleRotatePage}
                  onRotateAll={handleRotateAllPages}
                  onDeletePage={handleDeletePage}
                  onDuplicatePage={handleDuplicatePage}
                  onMovePage={handleMovePage}
                  onInsertBlankPage={handleInsertBlankPage}
                  onMergeFiles={handleMergeFiles}
                  onExtractSelectedPages={handleExtractPages}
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
                  onChangeWatermark={setWatermark}
                  pageNumbers={pageNumbers}
                  onChangePageNumbers={setPageNumbers}
                  metadata={metadata}
                  onChangeMetadata={setMetadata}
                  onSaveOverwrite={handleSaveOverwriteOriginal}
                  onSaveAs={handleSaveAsNewFile}
                  onExportPdf={handleSaveAndDownloadPdf}
                  onExportCurrentPagePng={handleExportCurrentPagePng}
                  onPrint={handlePrintPdf}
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
                    onRotatePage={handleRotatePage}
                    onMergeFiles={handleMergeFiles}
                    onClose={() => setShowThumbnailsSidebar(false)}
                  />
                )}

                <main
                  ref={mainViewportRef}
                  className="flex-1 overflow-auto relative bg-slate-200/80 dark:bg-slate-950 flex flex-col"
                >
                  <PdfPageWorkspace
                    pdfDoc={pdfDoc}
                    currentPage={currentPage}
                    totalPages={totalPages}
                    pageViewMode={pageViewMode}
                    scrollToPageSignal={scrollToPageSignal}
                    onPageVisibleInScroll={(visiblePage) => {
                      setCurrentPage(visiblePage);
                    }}
                    scale={scale}
                    nightPaperMode={nightPaperMode}
                    activeTool={
                      activeTab === 'read' || isViewOnlyLocked ? 'hand' : activeTool
                    }
                    onResetToolToSelect={() => setActiveTool('select')}
                    annotations={annotations}
                    formFields={formFields}
                    highlightFormFields={highlightFormFields}
                    isViewOnlyLocked={isViewOnlyLocked}
                    onUpdateFormField={handleUpdateFormField}
                    selectedAnnotationId={
                      activeTab === 'read' || isViewOnlyLocked ? null : selectedAnnotationId
                    }
                    onSelectAnnotation={(id) => {
                      if (activeTab !== 'read' && !isViewOnlyLocked) {
                        setSelectedAnnotationId(id);
                      }
                    }}
                    onAddAnnotation={handleAddAnnotation}
                    onUpdateAnnotation={handleUpdateAnnotation}
                    onDeleteAnnotation={handleDeleteAnnotation}
                    onDuplicateAnnotation={handleDuplicateAnnotation}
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
              onPageInputTextChange={setPageInputText}
              onJumpToPage={jumpToPage}
              sidebarOpen={showThumbnailsSidebar}
              onToggleSidebar={() => setShowThumbnailsSidebar(!showThumbnailsSidebar)}
              onOpenAbout={() => setIsAboutModalOpen(true)}
              onStartPresentation={() => setIsPresentationOpen(true)}
              scale={scale}
              isAutoFit={isAutoFit}
              onZoomOut={() => zoomBy(-0.12)}
              onZoomIn={() => zoomBy(0.12)}
              onFitWidth={fitWidth}
            />
          )}
        </>
      )}

      <UpdateBanner lang={lang} hasUnsavedChanges={unsavedTabIds.size > 0} />

      {/* ==================== 6. MODALS ==================== */}
      {pdfDoc && (
        <PresentationModeModal
          isOpen={isPresentationOpen}
          onClose={() => setIsPresentationOpen(false)}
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
        onClose={() => setIsSignatureModalOpen(false)}
        onSelectSignature={(dataUrl) =>
          insertGraphicOnCurrentPage('signature', dataUrl, 0.3, 0.11)
        }
        lang={lang}
      />

      <StampModal
        isOpen={isStampModalOpen}
        onClose={() => setIsStampModalOpen(false)}
        onSelectStamp={(dataUrl) => insertGraphicOnCurrentPage('stamp', dataUrl, 0.3, 0.11)}
        lang={lang}
      />

      <InstallAppModal
        isOpen={isInstallModalOpen}
        onClose={() => setIsInstallModalOpen(false)}
        canInstallNatively={Boolean(deferredInstallPrompt)}
        onTriggerNativeInstall={triggerNativeInstall}
        isOffline={isOffline}
        lang={lang}
      />

      <PageTextModal
        isOpen={isPageTextModalOpen}
        onClose={() => setIsPageTextModalOpen(false)}
        currentPage={currentPage}
        totalPages={totalPages}
        currentPageText={pagesTextMap.get(currentPage) || ''}
        allPagesTextMap={pagesTextMap}
        lang={lang}
      />

      <AboutVersionModal
        isOpen={isAboutModalOpen}
        onClose={() => setIsAboutModalOpen(false)}
        lang={lang}
      />
    </div>
  );
}

export default App;
