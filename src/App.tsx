import React, { useState, useRef } from 'react';
import { DocumentTabsBar } from './components/DocumentTabsBar';
import { WelcomeScreen } from './components/WelcomeScreen';
import { StatusBar } from './components/StatusBar';
import { AppMenuBar } from './components/AppMenuBar';
import { WorkspaceToolbar } from './components/WorkspaceToolbar';
import { FormFieldsBanner } from './components/FormFieldsBanner';
import { HelperBanner } from './components/HelperBanner';
import { SearchBar } from './components/SearchBar';
import { UpdateBanner } from './components/UpdateBanner';
import { canRedo, canUndo } from './state/history';
import { ToastHost, DropOverlay } from './components/ToastHost';
import { toggleFullscreen, uiActions, useUiStore } from './state/uiStore';
import { useUiEffects } from './state/useUiEffects';
import { toolHintText } from './services/toolHints';
import { useSaveActions } from './hooks/useSaveActions';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { usePageOperations } from './hooks/usePageOperations';
import { useAnnotationActions } from './hooks/useAnnotationActions';
import { useDocumentSession } from './hooks/useDocumentSession';
import { WorkspaceMain } from './components/WorkspaceMain';
import { ModalsHost } from './components/ModalsHost';

export function App() {
  useUiEffects();

  // Interface state lives in the UI store (see src/state/uiStore.ts).
  const lang = useUiStore((s) => s.lang);
  const pageViewMode = useUiStore((s) => s.pageViewMode);
  const openMenuId = useUiStore((s) => s.openMenuId);
  const isPresentationOpen = useUiStore((s) => s.isPresentationOpen);
  const isFullscreen = useUiStore((s) => s.isFullscreen);
  const activeTab = useUiStore((s) => s.activeTab);
  const activeTool = useUiStore((s) => s.activeTool);
  const isViewOnlyLocked = useUiStore((s) => s.isViewOnlyLocked);
  const showThumbnailsSidebar = useUiStore((s) => s.showThumbnailsSidebar);
  const showSearchBar = useUiStore((s) => s.showSearchBar);
  const highlightFormFields = useUiStore((s) => s.highlightFormFields);
  const darkMode = useUiStore((s) => s.darkMode);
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

  const session = useDocumentSession();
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
    totalPages,
    useVectorFontEngine,
    pageInputText,
    setPageInputText,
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
    pageNumbers,
    metadata,
    recentFiles,
    removeRecent,
    clearRecent,
    searchQuery,
    searchMatches,
    searchFocusRequest,
    runSearch,
    requestSearchFocus,
    scale,
    isAutoFit,
    zoomBy,
    fitWidth,
  } = session;

  const [defaultColor] = useState<string>('#1d4ed8');
  const imageUploadInputRef = useRef<HTMLInputElement | null>(null);

  const annotationOps = useAnnotationActions({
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
    recordHistory,
    handleClearAllFormFields,
    handleDeleteAnnotation,
    handleUndo,
    handleRedo,
    handleQuickInsertSymbolOrDate,
    insertGraphicOnCurrentPage,
    handleUploadImageAnnotation,
  } = annotationOps;

  const saveOps = useSaveActions({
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
  const {
    isExporting,
    handleSaveOverwriteOriginal,
    handleSaveAsNewFile,
    handleSaveAndDownloadPdf,
    handleExportCurrentPagePng,
    handlePrintPdf,
  } = saveOps;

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

  const pageOps = usePageOperations({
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
  const {
    handleRotatePage,
  } = pageOps;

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

          <WorkspaceMain
            pdfDoc={pdfDoc}
            session={session}
            pageOps={pageOps}
            saveOps={saveOps}
            annotationOps={annotationOps}
            defaultColor={defaultColor}
          />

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

      <ModalsHost pdfDoc={pdfDoc} session={session} insertGraphicOnCurrentPage={insertGraphicOnCurrentPage} />
    </div>
  );
}

export default App;
