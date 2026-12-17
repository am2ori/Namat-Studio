import React, {
  Suspense,
  lazy,
  useEffect,
  useState,
  useRef,
  useCallback,
  useMemo,
} from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { FileUp, CheckCircle2 } from 'lucide-react';
import { PdfAnnotation } from './types/pdf';
import { destroyPdfDocument, findSearchMatches } from './services/pdfEngine';
import { saveRecentFileRecord, updateRecentFileMeta } from './services/recentFilesDb';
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
import {
  closeTab,
  createBlankDocument,
  loadSampleDocument,
  openDocumentTab,
  openFilePicker,
  openFilesIntoTabs,
  openRecentFile,
  switchToTab,
} from './actions/documents';
import { jumpToPage } from './actions/navigation';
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
  persistedRecentBytes,
  recentIdByTab,
  refreshRecentFiles,
  removeRecentFile,
  useRecentFiles,
} from './state/recentFiles';
import { getPlatform } from './platform';
import { useUiStore, setUi, showToast, type BeforeInstallPromptEvent } from './state/uiStore';
import {
  useDocStore,
  useActiveDoc,
  setDoc,
  setView,
} from './state/documentStore';
import { hasUnsavedChanges } from './services/dirtyState';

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
  const openDocs = useDocStore((s) => s.tabs);
  const activeDocId = useDocStore((s) => s.activeId);
  const fileName = useActiveDoc('fileName');
  const desktopFilePath = useActiveDoc('desktopFilePath');
  const pdfBytes = useActiveDoc('pdfBytes');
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
  const isDraggingFileOver = useUiStore((s) => s.isDraggingFileOver);
  const isExporting = useUiStore((s) => s.isExporting);
  const isOffline = useUiStore((s) => s.isOffline);
  const deferredInstallPrompt = useUiStore((s) => s.deferredInstallPrompt);
  const toastMessage = useUiStore((s) => s.toastMessage);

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

  const imageUploadInputRef = useRef<HTMLInputElement | null>(null);
  const newTabFileInputRef = useRef<HTMLInputElement | null>(null);

  // Sync pageInputText whenever currentPage changes
  useEffect(() => {
    setView.pageInputText(String(currentPage));
  }, [currentPage]);

  // Load Recent Files from IndexedDB on startup
  useEffect(() => {
    void refreshRecentFiles();
  }, []);

  // Close top menus when clicking outside
  useEffect(() => {
    if (!openMenuId) return;
    const closeMenu = () => setUi.openMenuId(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, [openMenuId]);

  // Track Fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setUi.isFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }, []);

  // Toggle dark class on <html>
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  // Listen for PWA install prompt & online/offline status
  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setUi.deferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const handleOnline = () => setUi.isOffline(false);
    const handleOffline = () => {
      setUi.isOffline(true);
      showToast(
        lang === 'ar'
          ? 'أنت الآن في وضع عدم الاتصال — البرنامج يعمل بكامل مميزاته بدون إنترنت ✓'
          : 'Offline mode active — all features work without internet ✓'
      );
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [lang]);

  const handleTriggerNativeInstall = async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice?.outcome === 'accepted') {
      setUi.deferredInstallPrompt(null);
      setUi.isInstallModalOpen(false);
      showToast(lang === 'ar' ? 'تم تثبيت التطبيق بنجاح!' : 'App installed successfully!');
    }
  };

  useEffect(() => {
    const updateFit = () => {
      if (isAutoFit) {
        setView.scale(computeFitScale(basePageWidth, pageViewMode));
      }
    };
    updateFit();
    window.addEventListener('resize', updateFit);
    return () => window.removeEventListener('resize', updateFit);
  }, [isAutoFit, basePageWidth, showThumbnailsSidebar, activeTab, pageViewMode]);

  useEffect(() => {
    if (!pdfDoc) return;
    pdfDoc
      .getPage(currentPage)
      .then((page) => {
        const vp = page.getViewport({ scale: 1 });
        setView.basePageWidth(vp.width);
        if (isAutoFit) {
          setView.scale(computeFitScale(vp.width, pageViewMode));
        }
      })
      .catch(() => {});
  }, [pdfDoc, currentPage, isAutoFit, pageViewMode]);

  const firstThumbnail = thumbnails[0];

  // Update recent file entry when user navigates pages or edits annotations/fields
  useEffect(() => {
    if (!activeDocId || !pdfBytes || !fileName) return;
    const timer = window.setTimeout(async () => {
      const recId = recentIdByTab.get(activeDocId) || desktopFilePath || `file_${fileName}`;
      const meta = {
        id: recId,
        fileName,
        desktopFilePath,
        totalPages,
        lastPage: currentPage,
        lastOpenedAt: Date.now(),
        fileSize: pdfBytes.byteLength,
        thumbnailDataUrl: firstThumbnail || undefined,
        annotations,
        formFields,
      };
      if (persistedRecentBytes.get(recId) === pdfBytes) {
        await updateRecentFileMeta(recId, meta); // same PDF as before: only the small record changes
      } else {
        await saveRecentFileRecord({ ...meta, pdfBytes }); // new or changed PDF (e.g. a page was deleted)
        persistedRecentBytes.set(recId, pdfBytes);
      }
      void refreshRecentFiles();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [
    activeDocId,
    fileName,
    desktopFilePath,
    pdfBytes,
    totalPages,
    currentPage,
    firstThumbnail,
    annotations,
    formFields,
  ]);

  // Free the previous PDF.js document whenever it is replaced (page edit, tab switch) or closed.
  // Every page component has already aborted its render by the time this effect runs.
  const previousPdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  useEffect(() => {
    const previous = previousPdfDocRef.current;
    previousPdfDocRef.current = pdfDoc;
    if (previous && previous !== pdfDoc) void destroyPdfDocument(previous);
  }, [pdfDoc]);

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

  // Tabs holding changes that were not saved yet (shown with a dot, guarded on close / leave)
  const unsavedTabIds = useMemo(
    () => new Set(openDocs.filter((d) => hasUnsavedChanges(d)).map((d) => d.id)),
    [openDocs]
  );

  // The browser / app window must ask before it is closed or reloaded with unsaved work
  useEffect(() => {
    if (unsavedTabIds.size === 0) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsavedTabIds]);

  const handleTriggerOpenFilePicker = () => openFilePicker(() => newTabFileInputRef.current?.click());
  const handleCloseDocumentTab = (e: React.MouseEvent | null, tabId: string) => {
    e?.stopPropagation();
    return closeTab(tabId);
  };

  // Files opened from outside the app (Windows Explorer via the desktop host, or the installed PWA's
  // file association) arrive through the platform layer.
  useEffect(
    () =>
      getPlatform().onExternalFileOpen((file) =>
        openDocumentTab(file.bytes, file.name, { fullPath: file.fullPath, handle: file.handle })
      ),
    []
  );

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isPresentationOpen) return;

      if (e.key === 'F5') {
        if (pdfDoc) {
          e.preventDefault();
          if (e.shiftKey) jumpToPage(1);
          setUi.isPresentationOpen(true);
        }
        return;
      }

      if (e.key === 'F11') {
        e.preventDefault();
        handleToggleFullscreen();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!pdfDoc) return;
        if (e.shiftKey) {
          saveAsNewFile();
        } else {
          saveOverwriteOriginal();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        handleTriggerOpenFilePicker();
        return;
      }

      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedAnnotationId) {
        e.preventDefault();
        deleteAnnotation(selectedAnnotationId);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undoEdit();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redoEdit();
      } else if (e.key === 'PageDown' || (e.key === 'ArrowLeft' && !selectedAnnotationId)) {
        if (pdfDoc && currentPage < totalPages) {
          e.preventDefault();
          jumpToPage(currentPage + 1);
        }
      } else if (e.key === 'PageUp' || (e.key === 'ArrowRight' && !selectedAnnotationId)) {
        if (pdfDoc && currentPage > 1) {
          e.preventDefault();
          jumpToPage(currentPage - 1);
        }
      } else if (e.key === 'Home' && pdfDoc) {
        e.preventDefault();
        jumpToPage(1);
      } else if (e.key === 'End' && pdfDoc) {
        e.preventDefault();
        jumpToPage(totalPages);
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setView.isAutoFit(false);
        const delta = e.deltaY < 0 ? 0.1 : -0.1;
        setView.scale((s) => Math.max(0.35, Math.min(2.6, +(s + delta).toFixed(2))));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('wheel', handleWheel);
    };
  });

  // Insert Signature / Stamp / Uploaded Image directly onto center of current page
  const insertGraphicOnCurrentPage = (
    type: 'signature' | 'stamp' | 'image',
    dataUrl: string,
    defaultW = 0.3,
    defaultH = 0.11
  ) => {
    const newAnn: PdfAnnotation = {
      id: `ann_${Date.now()}`,
      pageNumber: currentPage,
      type,
      x: 0.5 - defaultW / 2,
      y: type === 'signature' || type === 'stamp' ? 0.72 : 0.4,
      width: defaultW,
      height: defaultH,
      color: '#000000',
      opacity: 1,
      strokeWidth: 1,
      fontSize: 16,
      imageDataUrl: dataUrl,
      createdAt: Date.now(),
    };
    addAnnotation(newAnn);
    setView.selectedAnnotationId(newAnn.id);
    setUi.activeTool('select');
    setUi.activeTab('edit');
    showToast(
      lang === 'ar'
        ? type === 'signature'
          ? 'تم وضع التوقيع! اسحبه للمكان المناسب'
          : type === 'stamp'
          ? 'تم وضع الختم! اسحبه للمكان المناسب'
          : 'تم إدراج الصورة! اسحبها أو كبرها كما تريد'
        : 'Added to page! Drag or resize as needed'
    );
  };

  const handleUploadImageAnnotation = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        insertGraphicOnCurrentPage('image', reader.result, 0.32, 0.2);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Smart Arabic & BiDi Search handler
  const handleRunSearch = (q: string) => {
    setView.searchQuery(q);
    const results = findSearchMatches(q, pagesTextMap);
    setView.searchMatches(results);
    if (results.length > 0) {
      jumpToPage(results[0].pageNumber);
    }
  };

  // The text index fills in progressively on long documents: keep the visible matches in step with it
  // (without jumping the page again).
  useEffect(() => {
    setView.searchMatches(findSearchMatches(searchQuery, pagesTextMap));
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
            openFilesIntoTabs(e.target.files);
          }
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Drag & Drop Fullscreen Overlay */}
      {isDraggingFileOver && (
        <div className="fixed inset-0 z-50 bg-blue-600/80 backdrop-blur-sm flex flex-col items-center justify-center text-white p-6 pointer-events-none">
          <FileUp className="w-16 h-16 mb-4 animate-bounce" />
          <h2 className="text-xl sm:text-3xl font-extrabold text-center">
            {lang === 'ar'
              ? 'أفلت ملف أو عدة ملفات PDF هنا لفتحها في تبويبات'
              : 'Drop one or more PDF files here to open in tabs'}
          </h2>
        </div>
      )}

      {/* Toast Notification Pill */}
      {toastMessage && (
        <div className="fixed bottom-14 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2 rounded-2xl bg-slate-900/95 dark:bg-white text-white dark:text-slate-900 font-bold text-xs sm:text-sm shadow-2xl border border-slate-700 whitespace-nowrap">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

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
          openFile: handleTriggerOpenFilePicker,
          createBlank: createBlankDocument,
          loadSample: loadSampleDocument,
          saveOverwrite: saveOverwriteOriginal,
          saveAs: saveAsNewFile,
          saveCopy: saveModifiedCopy,
          exportPagePng: exportCurrentPagePng,
          print: printPdf,
          openRecent: openRecentFile,
          clearRecent: clearRecentFiles,
          closeActiveTab: () => handleCloseDocumentTab(null, activeDocId),
          setViewMode: setUi.pageViewMode,
          startSlideshow: () => setUi.isPresentationOpen(true),
          toggleFullscreen: handleToggleFullscreen,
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
      <DocumentTabsBar
        lang={lang}
        docs={openDocs}
        activeDocId={activeDocId}
        unsavedTabIds={unsavedTabIds}
        onSwitch={switchToTab}
        onClose={handleCloseDocumentTab}
        onOpenNew={handleTriggerOpenFilePicker}
      />

      {/* ==================== 3. WELCOME SCREEN (WITH RECENT FILES LIST & COPYRIGHT FOOTER) ==================== */}
      {!pdfDoc ? (
        <WelcomeScreen
          lang={lang}
          recentFiles={recentFiles}
          onOpenFilePicker={handleTriggerOpenFilePicker}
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
              pickImage: () => imageUploadInputRef.current?.click(),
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
              openFile: handleTriggerOpenFilePicker,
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
              onQueryChange={handleRunSearch}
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

      <UpdateBanner lang={lang} hasUnsavedChanges={unsavedTabIds.size > 0} />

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
          insertGraphicOnCurrentPage('signature', dataUrl, 0.3, 0.11)
        }
        lang={lang}
      />

      <StampModal
        isOpen={isStampModalOpen}
        onClose={() => setUi.isStampModalOpen(false)}
        onSelectStamp={(dataUrl) => insertGraphicOnCurrentPage('stamp', dataUrl, 0.3, 0.11)}
        lang={lang}
      />

      <InstallAppModal
        isOpen={isInstallModalOpen}
        onClose={() => setUi.isInstallModalOpen(false)}
        canInstallNatively={Boolean(deferredInstallPrompt)}
        onTriggerNativeInstall={handleTriggerNativeInstall}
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
