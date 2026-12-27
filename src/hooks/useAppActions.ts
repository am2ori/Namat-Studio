import type { RefObject } from 'react';
import type { AppMenuActions } from '../components/AppMenuBar';
import type { WorkspaceToolbarActions } from '../components/WorkspaceToolbar';
import type { ShortcutCommand } from '../services/shortcuts';
import { toggleFullscreen, uiActions, useUiStore } from '../state/uiStore';
import type { DocumentSession } from './useDocumentSession';
import type { useAnnotationActions } from './useAnnotationActions';
import type { useCloseActions } from './useCloseActions';
import type { usePageOperations } from './usePageOperations';
import type { useSaveActions } from './useSaveActions';

export interface AppActionsDeps {
  session: DocumentSession;
  annotationOps: ReturnType<typeof useAnnotationActions>;
  saveOps: ReturnType<typeof useSaveActions>;
  pageOps: ReturnType<typeof usePageOperations>;
  closeOps: ReturnType<typeof useCloseActions>;
  imageUploadInputRef: RefObject<HTMLInputElement | null>;
}

/**
 * Builds the action objects for `AppMenuBar`, `WorkspaceToolbar` and the keyboard shortcut runner,
 * keeping `App.tsx` as a thin layout shell.
 */
export function useAppActions({
  session,
  annotationOps,
  saveOps,
  pageOps,
  closeOps,
  imageUploadInputRef,
}: AppActionsDeps) {
  const isViewOnlyLocked = useUiStore((s) => s.isViewOnlyLocked);

  const {
    setLang,
    setIsHomeShown,
    setPageViewMode,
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
    setDarkMode,
    setNightPaperMode,
  } = uiActions;

  const closeActiveTab = () => {
    if (session.activeDocId) void closeOps.closeTab(session.activeDocId);
  };

  const menuActions: AppMenuActions = {
    openFile: session.handleTriggerOpenFilePicker,
    createBlank: session.handleCreateBlankPdf,
    loadSample: session.handleLoadSampleDocument,
    saveOverwrite: saveOps.handleSaveOverwriteOriginal,
    saveAs: saveOps.handleSaveAsNewFile,
    saveCopy: saveOps.handleSaveAndDownloadPdf,
    exportFlattened: saveOps.handleExportFlattenedPdf,
    sharePdf: saveOps.handleSharePdf,
    exportPagePng: saveOps.handleExportCurrentPagePng,
    print: saveOps.handlePrintPdf,
    openRecent: session.handleOpenRecentFile,
    clearRecent: session.clearRecent,
    closeActiveTab,
    setViewMode: setPageViewMode,
    fitWidth: session.fitWidth,
    fitPage: session.fitPage,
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
  };

  const toolbarActions: WorkspaceToolbarActions = {
    setActiveTab,
    setActiveTool,
    setViewMode: setPageViewMode,
    fillAnywhere: () => {
      setActiveTab('edit');
      setActiveTool('text');
    },
    toggleSearch: () => setShowSearchBar((s) => !s),
    openPageText: () => setIsPageTextModalOpen(true),
    rotateCurrentPage: () => pageOps.handleRotatePage(session.currentPage, 90),
    print: saveOps.handlePrintPdf,
    openSignature: () => setIsSignatureModalOpen(true),
    openStamp: () => setIsStampModalOpen(true),
    quickInsert: annotationOps.handleQuickInsertSymbolOrDate,
    pickImage: () => imageUploadInputRef.current?.click(),
    undo: annotationOps.handleUndo,
    redo: annotationOps.handleRedo,
    startSlideshow: () => setIsPresentationOpen(true),
    toggleViewOnlyLock: () => {
      const nextLocked = !isViewOnlyLocked;
      setIsViewOnlyLocked(nextLocked);
      if (nextLocked) {
        setActiveTab('read');
        session.setSelectedAnnotationId(null);
      }
    },
    openFile: session.handleTriggerOpenFilePicker,
    saveOverwrite: saveOps.handleSaveOverwriteOriginal,
    saveAs: saveOps.handleSaveAsNewFile,
    saveCopy: saveOps.handleSaveAndDownloadPdf,
    exportFlattened: saveOps.handleExportFlattenedPdf,
    sharePdf: saveOps.handleSharePdf,
    exportPagePng: saveOps.handleExportCurrentPagePng,
  };

  const runShortcut = (command: ShortcutCommand): void => {
    switch (command.type) {
      case 'present':
        if (command.fromStart) session.jumpToPage(1);
        setIsPresentationOpen(true);
        break;
      case 'fullscreen':
        toggleFullscreen();
        break;
      case 'save':
        void saveOps.handleSaveOverwriteOriginal();
        break;
      case 'saveAs':
        void saveOps.handleSaveAsNewFile();
        break;
      case 'open':
        void session.handleTriggerOpenFilePicker();
        break;
      case 'new':
        void session.handleCreateBlankPdf();
        break;
      case 'find':
        setShowSearchBar(true);
        session.requestSearchFocus();
        break;
      case 'findNext':
        if (session.searchMatches.length > 0) {
          if (command.direction === 1) session.nextMatch();
          else session.prevMatch();
        } else {
          setShowSearchBar(true);
          session.requestSearchFocus();
        }
        break;
      case 'print':
        void saveOps.handlePrintPdf();
        break;
      case 'fitWidth':
        session.fitWidth();
        break;
      case 'zoom':
        session.zoomBy(command.direction * 0.12);
        break;
      case 'closeTab':
        closeActiveTab();
        break;
      case 'cycleTab':
        void session.cycleDocumentTab(command.direction);
        break;
      case 'leaveHome':
        setIsHomeShown(false);
        break;
      case 'deleteSelected':
        if (session.selectedAnnotationId) {
          annotationOps.handleDeleteAnnotation(session.selectedAnnotationId);
        }
        break;
      case 'undo':
        void annotationOps.handleUndo();
        break;
      case 'redo':
        void annotationOps.handleRedo();
        break;
      case 'goToPage':
        session.jumpToPage(command.page);
        break;
      case 'scrollPage': {
        const viewport = session.mainViewportRef.current;
        viewport?.scrollBy({ top: command.direction * viewport.clientHeight * 0.9, behavior: 'auto' });
        break;
      }
      case 'scroll':
        session.mainViewportRef.current?.scrollBy({ top: command.direction * 96, behavior: 'auto' });
        break;
    }
  };

  return { menuActions, toolbarActions, runShortcut };
}
