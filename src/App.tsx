import { useEffect, useRef, useState } from 'react';
import { DocumentTabsBar } from './components/DocumentTabsBar';
import { WelcomeScreen } from './components/WelcomeScreen';
import { StatusBar } from './components/StatusBar';
import { AppMenuBar } from './components/AppMenuBar';
import { WorkspaceToolbar } from './components/WorkspaceToolbar';
import { FormFieldsBanner } from './components/FormFieldsBanner';
import { HelperBanner } from './components/HelperBanner';
import { SearchBar } from './components/SearchBar';
import { UpdateBanner } from './components/UpdateBanner';
import { DesktopUpdateBanner } from './components/DesktopUpdateBanner';
import { canRedo, canUndo } from './state/history';
import { ToastHost, DropOverlay } from './components/ToastHost';
import { uiActions, useUiStore } from './state/uiStore';
import { useUiEffects } from './state/useUiEffects';
import { toolHintText } from './services/toolHints';
import { useSaveActions } from './hooks/useSaveActions';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { usePageOperations } from './hooks/usePageOperations';
import { useAnnotationActions } from './hooks/useAnnotationActions';
import { useDocumentSession } from './hooks/useDocumentSession';
import { useAppActions } from './hooks/useAppActions';
import { useContextMenus } from './hooks/useContextMenus';
import { WorkspaceMain } from './components/WorkspaceMain';
import { ModalsHost } from './components/ModalsHost';
import { ConfirmDialogHost } from './components/ConfirmDialog';
import { ContextMenu } from './components/ContextMenu';

export function App() {
  useUiEffects();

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
    setOpenMenuId,
    setIsPresentationOpen,
    setIsAboutModalOpen,
    setIsInstallModalOpen,
    setActiveTool,
    setShowThumbnailsSidebar,
    setShowSearchBar,
    setHighlightFormFields,
    setIsDraggingFileOver,
  } = uiActions;

  const session = useDocumentSession();
  const [defaultColor] = useState<string>('#E11D48');
  // Start page shown on demand (brand button) even while documents are open.
  const [showHome, setShowHome] = useState(false);
  useEffect(() => setShowHome(false), [session.activeDocId]);
  const imageUploadInputRef = useRef<HTMLInputElement | null>(null);

  const annotationOps = useAnnotationActions({
    pdfBytes: session.pdfBytes,
    pdfDoc: session.pdfDoc,
    annotations: session.annotations,
    formFields: session.formFields,
    history: session.history,
    selectedAnnotationId: session.selectedAnnotationId,
    currentPage: session.currentPage,
    lang,
    setAnnotations: session.setAnnotations,
    setFormFields: session.setFormFields,
    setHistory: session.setHistory,
    setSelectedAnnotationId: session.setSelectedAnnotationId,
    reloadCurrentTabBytes: session.reloadCurrentTabBytes,
  });

  const saveOps = useSaveActions({
    pdfBytes: session.pdfBytes,
    pdfDoc: session.pdfDoc,
    annotations: session.annotations,
    formFields: session.formFields,
    watermark: session.watermark,
    pageNumbers: session.pageNumbers,
    metadata: session.metadata,
    fileName: session.fileName,
    desktopFilePath: session.desktopFilePath,
    fileHandle: session.fileHandle,
    currentPage: session.currentPage,
    totalPages: session.totalPages,
    password: session.activePassword,
    lang,
    setFileName: session.setFileName,
    setFileHandle: session.setFileHandle,
    setDesktopFilePath: session.setDesktopFilePath,
    markActiveTabSaved: session.markActiveTabSaved,
  });

  const pageOps = usePageOperations({
    pdfBytes: session.pdfBytes,
    password: session.activePassword,
    annotations: session.annotations,
    formFields: session.formFields,
    totalPages: session.totalPages,
    lang,
    useVectorFontEngine: session.useVectorFontEngine,
    setAnnotations: session.setAnnotations,
    setFormFields: session.setFormFields,
    reloadCurrentTabBytes: session.reloadCurrentTabBytes,
    recordHistory: annotationOps.recordHistory,
    jumpToPage: session.jumpToPage,
  });

  const { menuActions, toolbarActions, runShortcut } = useAppActions({
    session,
    annotationOps,
    saveOps,
    pageOps,
    imageUploadInputRef,
  });

  const { contextMenu, closeContextMenu, openPageContextMenu, openThumbnailContextMenu, openTabContextMenu } =
    useContextMenus({
      lang,
      isViewOnlyLocked,
      session,
      annotationOps,
      pageOps,
    });

  useKeyboardShortcuts({
    context: {
      lang,
      hasDocument: !!session.pdfDoc,
      currentPage: session.currentPage,
      totalPages: session.totalPages,
      hasSelectedAnnotation: !!session.selectedAnnotationId,
    },
    paused: isPresentationOpen,
    zoomByWheel: (delta) => session.zoomBy(delta),
    run: runShortcut,
  });

  const helperBannerText =
    !session.pdfDoc || isViewOnlyLocked || (activeTab !== 'edit' && activeTool === 'hand')
      ? null
      : toolHintText(lang, activeTool);
  const currentPageFormFieldsCount = session.formFields.filter(
    (f) => f.pageNumber === session.currentPage
  ).length;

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
          session.handleOpenFilesIntoTabs(e.dataTransfer.files);
        }
      }}
      className="notranslate h-[100dvh] w-screen flex flex-col bg-[#FAF9F6] dark:bg-[#0B0C0F] text-[#111216] dark:text-white overflow-hidden select-none"
    >
      <input
        ref={imageUploadInputRef}
        type="file"
        accept="image/*"
        onChange={annotationOps.handleUploadImageAnnotation}
        className="hidden"
      />
      <input
        ref={session.newTabFileInputRef}
        type="file"
        accept="application/pdf"
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            session.handleOpenFilesIntoTabs(e.target.files);
          }
          e.target.value = '';
        }}
        className="hidden"
      />

      <DropOverlay />
      <ToastHost />
      <ConfirmDialogHost />
      <ContextMenu menu={contextMenu} onClose={closeContextMenu} />

      <AppMenuBar
        lang={lang}
        hasDocument={!!session.pdfDoc}
        isViewOnlyLocked={isViewOnlyLocked}
        recentFiles={session.recentFiles}
        pageViewMode={pageViewMode}
        isFullscreen={isFullscreen}
        darkMode={darkMode}
        openMenuId={openMenuId}
        setOpenMenuId={setOpenMenuId}
        actions={menuActions}
        onGoHome={() => setShowHome(true)}
      />

      <DocumentTabsBar
        lang={lang}
        docs={session.openDocs}
        activeDocId={session.activeDocId}
        unsavedTabIds={session.unsavedTabIds}
        onSwitch={(id) => {
          setShowHome(false);
          return session.handleSwitchDocumentTab(id);
        }}
        onClose={session.handleCloseDocumentTab}
        onOpenNew={session.handleTriggerOpenFilePicker}
        onTabContextMenu={openTabContextMenu}
      />

      {!session.pdfDoc || showHome ? (
        <WelcomeScreen
          lang={lang}
          recentFiles={session.recentFiles}
          onOpenFilePicker={session.handleTriggerOpenFilePicker}
          onCreateBlankPdf={session.handleCreateBlankPdf}
          onLoadSample={session.handleLoadSampleDocument}
          onOpenRecent={(rec) => {
            setShowHome(false);
            return session.handleOpenRecentFile(rec);
          }}
          onRemoveRecent={session.removeRecent}
          onClearRecent={session.clearRecent}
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
            canUndo={canUndo(session.history)}
            canRedo={canRedo(session.history)}
            isExporting={saveOps.isExporting}
            openMenuId={openMenuId}
            setOpenMenuId={setOpenMenuId}
            actions={toolbarActions}
          />

          {session.formFields.length > 0 && (activeTab === 'read' || activeTab === 'edit') && (
            <FormFieldsBanner
              lang={lang}
              fieldCount={session.formFields.length}
              currentPageFieldCount={currentPageFormFieldsCount}
              highlightFields={highlightFormFields}
              onToggleHighlight={() => setHighlightFormFields(!highlightFormFields)}
              canClear={!isViewOnlyLocked}
              onClearAll={annotationOps.handleClearAllFormFields}
            />
          )}

          {helperBannerText && (
            <HelperBanner lang={lang} text={helperBannerText} onCancel={() => setActiveTool('select')} />
          )}

          {showSearchBar && (
            <SearchBar
              lang={lang}
              query={session.searchQuery}
              matches={session.searchMatches}
              activeMatchIndex={session.activeMatchIndex}
              currentPage={session.currentPage}
              onQueryChange={session.runSearch}
              onJumpToPage={session.jumpToPage}
              onNextMatch={session.nextMatch}
              onPrevMatch={session.prevMatch}
              onSelectMatch={session.selectMatch}
              onClose={() => setShowSearchBar(false)}
              focusRequest={session.searchFocusRequest}
            />
          )}

          <WorkspaceMain
            pdfDoc={session.pdfDoc}
            session={session}
            pageOps={pageOps}
            saveOps={saveOps}
            annotationOps={annotationOps}
            defaultColor={defaultColor}
            onPageContextMenu={openPageContextMenu}
            onThumbnailContextMenu={openThumbnailContextMenu}
          />

          {(activeTab === 'read' || activeTab === 'edit' || activeTab === 'tools' || isViewOnlyLocked) && (
            <StatusBar
              lang={lang}
              currentPage={session.currentPage}
              totalPages={session.totalPages}
              pageInputText={session.pageInputText}
              onPageInputTextChange={session.setPageInputText}
              onJumpToPage={session.jumpToPage}
              sidebarOpen={showThumbnailsSidebar}
              onToggleSidebar={() => setShowThumbnailsSidebar(!showThumbnailsSidebar)}
              onOpenAbout={() => setIsAboutModalOpen(true)}
              onStartPresentation={() => setIsPresentationOpen(true)}
              scale={session.scale}
              zoomMode={session.zoomMode}
              onZoomOut={() => session.zoomBy(-0.12)}
              onZoomIn={() => session.zoomBy(0.12)}
              onFitWidth={session.fitWidth}
              onFitPage={session.fitPage}
            />
          )}
        </>
      )}

      <UpdateBanner lang={lang} hasUnsavedChanges={session.unsavedTabIds.size > 0} />
      <DesktopUpdateBanner lang={lang} hasUnsavedChanges={session.unsavedTabIds.size > 0} />

      <ModalsHost
        pdfDoc={session.pdfDoc}
        session={session}
        insertGraphicOnCurrentPage={annotationOps.insertGraphicOnCurrentPage}
      />
    </div>
  );
}

export default App;
