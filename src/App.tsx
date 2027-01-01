import { useRef } from 'react';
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
import { useCloseActions } from './hooks/useCloseActions';
import { useContextMenus } from './hooks/useContextMenus';
import { useDesktopShell } from './hooks/useDesktopShell';
import { useSidebarFit } from './hooks/useSidebarFit';
import { getPlatform } from './platform';
import { WorkspaceMain } from './components/WorkspaceMain';
import { ModalsHost } from './components/ModalsHost';
import { ConfirmDialogHost } from './components/ConfirmDialog';
import { ContextMenu } from './components/ContextMenu';

const DEFAULT_COLOR = '#E11D48';

export function App() {
  useUiEffects();

  const lang = useUiStore((s) => s.lang);
  const pageViewMode = useUiStore((s) => s.pageViewMode);
  const openMenuId = useUiStore((s) => s.openMenuId);
  const isHomeShown = useUiStore((s) => s.isHomeShown);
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
    setIsHomeShown,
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
  const imageUploadInputRef = useRef<HTMLInputElement | null>(null);
  // The document on the screen. While the start page is shown over it, nothing may act on what the user cannot see.
  const shownPdfDoc = isHomeShown ? null : session.pdfDoc;

  const annotationOps = useAnnotationActions({ session, lang });
  const saveOps = useSaveActions({ session, lang });
  const pageOps = usePageOperations({ session, lang, recordHistory: annotationOps.recordHistory });
  const closeOps = useCloseActions({
    session,
    saveTabBeforeClosing: saveOps.saveTabBeforeClosing,
    lang,
  });

  useDesktopShell({
    hasUnsavedChanges: session.unsavedTabIds.size > 0,
    onCloseRequested: (closeWindow) => void closeOps.closeEverything(closeWindow),
  });

  useSidebarFit();

  const { menuActions, toolbarActions, runShortcut } = useAppActions({
    session,
    annotationOps,
    saveOps,
    pageOps,
    closeOps,
    imageUploadInputRef,
  });

  const { contextMenu, closeContextMenu, openPageContextMenu, openThumbnailContextMenu, openTabContextMenu } =
    useContextMenus({
      lang,
      isViewOnlyLocked,
      session,
      annotationOps,
      pageOps,
      closeOps,
    });

  useKeyboardShortcuts({
    context: {
      lang,
      hasDocument: Boolean(shownPdfDoc),
      homeOverDocument: isHomeShown && Boolean(session.pdfDoc),
      ownWindow: Boolean(getPlatform().desktop),
      currentPage: session.currentPage,
      totalPages: session.totalPages,
      hasSelectedAnnotation: !!session.selectedAnnotationId,
    },
    paused: isPresentationOpen,
    zoomByWheel: (delta, about) => {
      if (!shownPdfDoc) return;
      session.zoomAbout.current = about;
      session.zoomBy(delta);
    },
    run: runShortcut,
  });

  const helperBannerText =
    isViewOnlyLocked || (activeTab !== 'edit' && activeTool === 'hand')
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
        hasDocument={Boolean(shownPdfDoc)}
        isViewOnlyLocked={isViewOnlyLocked}
        recentFiles={session.recentFiles}
        pageViewMode={pageViewMode}
        isFullscreen={isFullscreen}
        darkMode={darkMode}
        openMenuId={openMenuId}
        setOpenMenuId={setOpenMenuId}
        actions={menuActions}
        onGoHome={() => setIsHomeShown(true)}
      />

      <DocumentTabsBar
        lang={lang}
        docs={session.openDocs}
        activeDocId={session.activeDocId}
        unsavedTabIds={session.unsavedTabIds}
        isHomeShown={isHomeShown}
        onSwitch={(id) => void session.handleSwitchDocumentTab(id)}
        onClose={(id) => void closeOps.closeTab(id)}
        onOpenNew={session.handleTriggerOpenFilePicker}
        onTabContextMenu={openTabContextMenu}
      />

      {!shownPdfDoc ? (
        <WelcomeScreen
          lang={lang}
          recentFiles={session.recentFiles}
          onOpenFilePicker={session.handleTriggerOpenFilePicker}
          onCreateBlankPdf={session.handleCreateBlankPdf}
          onLoadSample={session.handleLoadSampleDocument}
          onOpenRecent={(rec) => void session.handleOpenRecentFile(rec)}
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
              reading={session.pagesTextMap.size < session.totalPages}
            />
          )}

          <WorkspaceMain
            pdfDoc={shownPdfDoc}
            session={session}
            pageOps={pageOps}
            saveOps={saveOps}
            annotationOps={annotationOps}
            defaultColor={DEFAULT_COLOR}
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
        pdfDoc={shownPdfDoc}
        session={session}
        insertGraphicOnCurrentPage={annotationOps.insertGraphicOnCurrentPage}
      />
    </div>
  );
}

export default App;
