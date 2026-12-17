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
import {
  PageViewMode,
  PdfAnnotation,
  PdfFormField,
  PdfDocumentMetadata,
  OpenPdfDocumentTab,
  RecentPdfFileMeta,
} from './types/pdf';
import {
  loadPdfJsDocument,
  extractAllFormFields,
  renderPageThumbnail,
  extractAllPagesText,
  destroyPdfDocument,
  findSearchMatches,
  exportFlattenedPdfBytes,
  InvalidPdfOutputError,
  verifyPdfOutput,
  rotatePageBytes,
  rotateAllPagesBytes,
  rotateAnnotationsForPage,
  rotateFormFieldsForPage,
  remapAnnotationsOnPageMove,
  remapAnnotationsOnPageDuplicate,
  remapAnnotationsOnPageInsert,
  remapAnnotationsOnPagesExtract,
  deletePageBytes,
  duplicatePageBytes,
  movePageBytes,
  insertBlankPageBytes,
  mergePdfFilesBytes,
  extractPagesBytes,
  createBlankPdfDocumentBytes,
  createSamplePdfBytes,
} from './services/pdfEngine';
import {
  getAllRecentFiles,
  getRecentFileBytes,
  saveRecentFileRecord,
  updateRecentFileMeta,
  removeRecentFileRecord,
  clearAllRecentFiles,
  requestPersistentStorage,
} from './services/recentFilesDb';
import { makeRecentFileId } from './services/fileFingerprint';
import { APP_AUTHOR, APP_WEBSITE_LABEL } from './version';
import { PdfPageWorkspace } from './components/PdfPageWorkspace';
import { ThumbnailsSidebar } from './components/ThumbnailsSidebar';
import { DocumentTabsBar } from './components/DocumentTabsBar';
import { WelcomeScreen } from './components/WelcomeScreen';
import { StatusBar } from './components/StatusBar';
import { AppMenuBar } from './components/AppMenuBar';
import { WorkspaceToolbar } from './components/WorkspaceToolbar';
import { moveAnnotationPatch } from './services/annotationGeometry';
import { FormFieldsBanner } from './components/FormFieldsBanner';
import { HelperBanner } from './components/HelperBanner';
import { SearchBar } from './components/SearchBar';
import { lazyModal } from './components/lazyModal';
import { UpdateBanner } from './components/UpdateBanner';
import { ThumbnailQueue } from './services/thumbnailQueue';
import { getPlatform, type WritableFileHandle } from './platform';
import { useUiStore, setUi, showToast, type BeforeInstallPromptEvent } from './state/uiStore';
import {
  useDocStore,
  useActiveDoc,
  setDoc,
  setView,
  VIEW_RESET,
  markActiveTabSaved,
  DEFAULT_WATERMARK,
  DEFAULT_PAGE_NUMBERS,
} from './state/documentStore';

import { editSignature, hasUnsavedChanges } from './services/dirtyState';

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
  const platform = getPlatform();

  // The open documents and what is shown of the active one live in the document store (src/state/documentStore.ts)
  const openDocs = useDocStore((s) => s.tabs);
  const activeDocId = useDocStore((s) => s.activeId);
  const fileName = useActiveDoc('fileName');
  const desktopFilePath = useActiveDoc('desktopFilePath');
  const fileHandle = useActiveDoc('fileHandle');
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

  // Recent Files History from IndexedDB
  const [recentFiles, setRecentFiles] = useState<RecentPdfFileMeta[]>([]);
  // Which exact PDF bytes are already stored in IndexedDB per recent file, so moving between pages
  // only rewrites the small record instead of the whole PDF.
  const persistedRecentBytesRef = useRef<Map<string, Uint8Array>>(new Map());
  // tab id -> key of that file in "Recent files" (path on disk, or name + fingerprint of the opened bytes).
  // Fixed when the tab opens, so renaming ("Save as") or editing the PDF never creates a second entry.
  const recentIdByTabRef = useRef<Map<string, string>>(new Map());

  // Native Desktop Menus & Save Options Dropdowns

  // Presentation / Slideshow & Fullscreen & About Modal state

  // Multi-Document Tabs State

  // Active Document Live State
  const [useVectorFontEngine] = useState<boolean>(false);

  // UI & Navigation state
  const [defaultColor] = useState<string>('#1d4ed8');

  // Modals state

  // Search state

  // Native Interactive Form Fields (AcroForm) + Custom Annotations + Undo/Redo History

  // Document-level enhancements for active document

  const imageUploadInputRef = useRef<HTMLInputElement | null>(null);
  const newTabFileInputRef = useRef<HTMLInputElement | null>(null);
  const mainViewportRef = useRef<HTMLElement | null>(null);
  const thumbnailTaskGenRef = useRef<number>(0);
  const thumbnailQueueRef = useRef<ThumbnailQueue | null>(null);

  // Sync pageInputText whenever currentPage changes
  useEffect(() => {
    setView.pageInputText(String(currentPage));
  }, [currentPage]);

  // Load Recent Files from IndexedDB on startup
  const refreshRecentFiles = useCallback(async () => {
    const list = await getAllRecentFiles();
    setRecentFiles(list);
  }, []);

  useEffect(() => {
    refreshRecentFiles();
  }, [refreshRecentFiles]);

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

  // Programmatic jump to a specific page (scrolls smoothly in continuous mode)
  const jumpToPage = useCallback(
    (targetPage: number) => {
      const clamped = Math.max(1, Math.min(totalPages, Math.round(targetPage)));
      setDoc.currentPage(clamped);
      setView.pageInputText(String(clamped));
      setView.scrollToPageSignal({ page: clamped, seq: Date.now() + Math.random() });
    },
    [totalPages]
  );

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

  // Smart Auto-Fit Scale Calculator
  const computeFitScaleForWidth = useCallback(
    (pageWidthPt: number, mode: PageViewMode = pageViewMode) => {
      const container = mainViewportRef.current;
      const availableWidth = container ? container.clientWidth : window.innerWidth;
      const horizontalPadding = window.innerWidth < 640 ? 20 : 52;
      const divisor = mode === 'two-page' ? pageWidthPt * 2 + 24 : pageWidthPt;
      const targetWidth = Math.max(260, availableWidth - horizontalPadding);
      const fitted = targetWidth / Math.max(1, divisor);
      return Math.max(0.35, Math.min(1.35, +fitted.toFixed(2)));
    },
    [pageViewMode]
  );

  useEffect(() => {
    const updateFit = () => {
      if (isAutoFit) {
        setView.scale(computeFitScaleForWidth(basePageWidth, pageViewMode));
      }
    };
    updateFit();
    window.addEventListener('resize', updateFit);
    return () => window.removeEventListener('resize', updateFit);
  }, [isAutoFit, basePageWidth, showThumbnailsSidebar, activeTab, pageViewMode, computeFitScaleForWidth]);

  useEffect(() => {
    if (!pdfDoc) return;
    pdfDoc
      .getPage(currentPage)
      .then((page) => {
        const vp = page.getViewport({ scale: 1 });
        setView.basePageWidth(vp.width);
        if (isAutoFit) {
          setView.scale(computeFitScaleForWidth(vp.width, pageViewMode));
        }
      })
      .catch(() => {});
  }, [pdfDoc, currentPage, isAutoFit, pageViewMode, computeFitScaleForWidth]);

  const firstThumbnail = thumbnails[0];

  // Update recent file entry when user navigates pages or edits annotations/fields
  useEffect(() => {
    if (!activeDocId || !pdfBytes || !fileName) return;
    const timer = window.setTimeout(async () => {
      const recId = recentIdByTabRef.current.get(activeDocId) || desktopFilePath || `file_${fileName}`;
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
      if (persistedRecentBytesRef.current.get(recId) === pdfBytes) {
        await updateRecentFileMeta(recId, meta); // same PDF as before: only the small record changes
      } else {
        await saveRecentFileRecord({ ...meta, pdfBytes }); // new or changed PDF (e.g. a page was deleted)
        persistedRecentBytesRef.current.set(recId, pdfBytes);
      }
      refreshRecentFiles();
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
    refreshRecentFiles,
  ]);

  // Free the previous PDF.js document whenever it is replaced (page edit, tab switch) or closed.
  // Every page component has already aborted its render by the time this effect runs.
  const previousPdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  useEffect(() => {
    const previous = previousPdfDocRef.current;
    previousPdfDocRef.current = pdfDoc;
    if (previous && previous !== pdfDoc) void destroyPdfDocument(previous);
  }, [pdfDoc]);

  // Prepare lazy thumbnails and incremental text indexing for a loaded PDFDocumentProxy.
  // Thumbnails are rendered only when a list asks for them (see LazyThumbFrame).
  const populateThumbnailsAndText = useCallback(async (doc: pdfjsLib.PDFDocumentProxy) => {
    const genId = ++thumbnailTaskGenRef.current;
    thumbnailQueueRef.current?.dispose();

    setView.thumbnails(new Array(doc.numPages).fill(''));
    setView.pagesTextMap(new Map());

    const queue = new ThumbnailQueue(
      (pageNumber) => renderPageThumbnail(doc, pageNumber, 180),
      (pageNumber, dataUrl) => {
        if (thumbnailTaskGenRef.current !== genId) return;
        setView.thumbnails((prev) => {
          if (prev.length !== doc.numPages || prev[pageNumber - 1] === dataUrl) return prev;
          const next = prev.slice();
          next[pageNumber - 1] = dataUrl;
          return next;
        });
      }
    );
    thumbnailQueueRef.current = queue;
    setView.thumbnailEpoch(genId);
    queue.request(1); // the first page is always needed (recent files card)

    const isStale = () => thumbnailTaskGenRef.current !== genId;
    const textMap = await extractAllPagesText(doc, {
      shouldCancel: isStale,
      onProgress: (partial) => {
        if (!isStale()) setView.pagesTextMap(new Map(partial));
      },
    });
    if (!isStale()) setView.pagesTextMap(textMap);
  }, []);

  const requestThumbnail = useCallback(
    (pageNumber: number) => thumbnailQueueRef.current?.request(pageNumber),
    // a new epoch means a new queue: hand out new callbacks so mounted frames re-request
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [thumbnailEpoch]
  );
  const cancelThumbnail = useCallback(
    (pageNumber: number) => thumbnailQueueRef.current?.cancel(pageNumber),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [thumbnailEpoch]
  );

  // Reload modified bytes inside the CURRENT active tab
  const reloadCurrentTabBytes = useCallback(
    async (bytes: Uint8Array, vectorFontMode = useVectorFontEngine) => {
      try {
        const doc = await loadPdfJsDocument(bytes, vectorFontMode);
        const firstPage = await doc.getPage(Math.min(currentPage, doc.numPages));
        const vp = firstPage.getViewport({ scale: 1 });

        setDoc.pdfBytes(bytes);
        setView.pdfDoc(doc);
        setDoc.totalPages(doc.numPages);
        setDoc.currentPage((prev) => Math.min(Math.max(1, prev), doc.numPages));
        setView.basePageWidth(vp.width);
        if (isAutoFit) {
          setView.scale(computeFitScaleForWidth(vp.width, pageViewMode));
        }

        populateThumbnailsAndText(doc);
      } catch (err) {
        console.error('Failed to reload PDF bytes:', err);
        showToast(lang === 'ar' ? 'تعذر تحديث صفحات الملف' : 'Failed to reload PDF pages');
      }
    },
    [
      currentPage,
      isAutoFit,
      populateThumbnailsAndText,
      useVectorFontEngine,
      computeFitScaleForWidth,
      pageViewMode,
      lang,
    ]
  );

  // Create and activate a brand new Document Tab safely (and save to Recent Files)
  const openNewDocumentTab = useCallback(
    async (
      bytes: Uint8Array,
      name: string,
      options?: {
        fullPath?: string;
        handle?: WritableFileHandle;
        initialPage?: number;
        restoredAnnotations?: PdfAnnotation[];
        restoredFormFields?: PdfFormField[];
        /** Key in "Recent files" when reopening one of its entries (keeps the same entry). */
        recentId?: string;
      }
    ) => {
      try {
        const doc = await loadPdfJsDocument(bytes, useVectorFontEngine);
        const startPage = Math.max(1, Math.min(doc.numPages, options?.initialPage || 1));
        const firstPage = await doc.getPage(startPage);
        const vp = firstPage.getViewport({ scale: 1 });
        const extractedFields =
          options?.restoredFormFields && options.restoredFormFields.length > 0
            ? options.restoredFormFields
            : await extractAllFormFields(doc);
        const initialAnns = options?.restoredAnnotations || [];

        const newTabId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const cleanTitle = name.replace(/\.pdf$/i, '');
        const initialMeta: PdfDocumentMetadata = {
          title: cleanTitle,
          author: `${APP_AUTHOR} (${APP_WEBSITE_LABEL})`,
          subject: 'PDF Document',
          keywords: 'PDF, UTS Studio',
        };
        // "Clean" means: the file as it is on disk. Annotations / field values restored from the
        // Recent Files list are unsaved work, so they count as changes against this baseline.
        const pristineFields =
          options?.restoredFormFields && options.restoredFormFields.length > 0
            ? await extractAllFormFields(doc)
            : extractedFields;
        const savedSignature = editSignature({
          pdfBytes: bytes,
          annotations: [],
          formFields: pristineFields,
          watermark: { ...DEFAULT_WATERMARK },
          pageNumbers: { ...DEFAULT_PAGE_NUMBERS },
          metadata: initialMeta,
        });

        const newTab: OpenPdfDocumentTab = {
          id: newTabId,
          fileName: name,
          desktopFilePath: options?.fullPath,
          fileHandle: options?.handle,
          pdfBytes: bytes,
          currentPage: startPage,
          totalPages: doc.numPages,
          annotations: initialAnns,
          formFields: extractedFields,
          undoStack: [],
          redoStack: [],
          watermark: { ...DEFAULT_WATERMARK },
          pageNumbers: { ...DEFAULT_PAGE_NUMBERS },
          metadata: initialMeta,
          savedSignature,
        };

        const recId =
          options?.recentId ||
          (await makeRecentFileId({ desktopFilePath: options?.fullPath, fileName: name, bytes }));
        recentIdByTabRef.current.set(newTabId, recId);

        // One update: the new tab, and everything shown of it, appear together
        useDocStore.setState((state) => ({
          tabs: [...state.tabs, newTab],
          activeId: newTabId,
          pdfDoc: doc,
          basePageWidth: vp.width,
          scale: computeFitScaleForWidth(vp.width, pageViewMode),
          isAutoFit: true,
          pageInputText: String(startPage),
          ...VIEW_RESET,
        }));

        if (startPage > 1) {
          setTimeout(() => {
            setView.scrollToPageSignal({ page: startPage, seq: Date.now() });
          }, 120);
        }

        if (extractedFields.length > 0) {
          showToast(
            lang === 'ar'
              ? `تم اكتشاف ${extractedFields.length} حقل تفاعلي قابل للتعبئة المباشرة ✓`
              : `Detected ${extractedFields.length} interactive fillable form fields ✓`
          );
        }

        // Render first page thumbnail immediately for Recent Files DB
        const firstThumb = await renderPageThumbnail(doc, 1, 180);
        await saveRecentFileRecord({
          id: recId,
          fileName: name,
          desktopFilePath: options?.fullPath,
          totalPages: doc.numPages,
          lastPage: startPage,
          lastOpenedAt: Date.now(),
          fileSize: bytes.byteLength,
          thumbnailDataUrl: firstThumb,
          pdfBytes: bytes,
          annotations: initialAnns,
          formFields: extractedFields,
        });
        persistedRecentBytesRef.current.set(recId, bytes);
        refreshRecentFiles();
        void requestPersistentStorage(); // ask the browser to keep these files (once per page load)

        populateThumbnailsAndText(doc);
      } catch (err) {
        console.error('Error opening PDF tab:', err);
        showToast(
          lang === 'ar'
            ? `تعذر فتح الملف "${name}"، تأكد أنه ملف PDF سليم`
            : `Could not open "${name}", please verify it is a valid PDF`
        );
      }
    },
    [
      populateThumbnailsAndText,
      useVectorFontEngine,
      computeFitScaleForWidth,
      pageViewMode,
      lang,
      refreshRecentFiles,
    ]
  );

  // Reopen a file from Recent Files list
  const handleOpenRecentFile = async (rec: RecentPdfFileMeta) => {
    const existingTab = openDocs.find(
      (d) =>
        recentIdByTabRef.current.get(d.id) === rec.id ||
        (rec.desktopFilePath && d.desktopFilePath === rec.desktopFilePath)
    );
    if (existingTab) {
      await handleSwitchDocumentTab(existingTab.id);
      return;
    }

    const storedBytes = await getRecentFileBytes(rec.id);
    if (!storedBytes) {
      showToast(
        lang === 'ar'
          ? `تعذر العثور على نسخة «${rec.fileName}» المحفوظة، فأُزيل من القائمة`
          : `The stored copy of "${rec.fileName}" is gone, so it was removed from the list`
      );
      await removeRecentFileRecord(rec.id);
      refreshRecentFiles();
      return;
    }

    await openNewDocumentTab(storedBytes, rec.fileName, {
      fullPath: rec.desktopFilePath,
      initialPage: rec.lastPage || 1,
      restoredAnnotations: rec.annotations || [],
      restoredFormFields: rec.formFields || [],
      recentId: rec.id,
    });
  };

  // Show another open tab. `closing` is a tab to remove in the same update (closing the one on screen).
  // Returns false when the other file could not be loaded; then nothing changes.
  const handleSwitchDocumentTab = async (tabId: string, closing?: string): Promise<boolean> => {
    if (tabId === activeDocId && !closing) return true;
    const target = useDocStore.getState().tabs.find((d) => d.id === tabId);
    if (!target) return false;

    try {
      const doc = await loadPdfJsDocument(target.pdfBytes, useVectorFontEngine);
      const page = await doc.getPage(Math.min(target.currentPage, doc.numPages));
      const vp = page.getViewport({ scale: 1 });

      // One update: the other tab and everything shown of it appear together
      useDocStore.setState((state) => ({
        tabs: closing ? state.tabs.filter((d) => d.id !== closing) : state.tabs,
        activeId: target.id,
        pdfDoc: doc,
        basePageWidth: vp.width,
        scale: computeFitScaleForWidth(vp.width, pageViewMode),
        pageInputText: String(target.currentPage),
        ...VIEW_RESET,
      }));

      populateThumbnailsAndText(doc);

      // Back to the page the user left (the view starts at the top, as it does when a file is opened)
      const resumePage = target.currentPage;
      if (resumePage > 1) {
        setTimeout(() => setView.scrollToPageSignal({ page: resumePage, seq: Date.now() }), 120);
      }
      return true;
    } catch (err) {
      console.error('Error switching tab:', err);
      return false;
    }
  };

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

  // Close an open Document Tab
  const handleCloseDocumentTab = async (e: React.MouseEvent | null, tabId: string) => {
    e?.stopPropagation();
    if (unsavedTabIds.has(tabId)) {
      const name = openDocs.find((d) => d.id === tabId)?.fileName || '';
      const ok = await platform.confirm(
        lang === 'ar'
          ? `في الملف «${name}» تعديلات غير محفوظة. هل تريد إغلاقه وفقدانها؟`
          : `"${name}" has unsaved changes. Close it and lose them?`
      );
      if (!ok) return;
    }
    const remaining = openDocs.filter((d) => d.id !== tabId);

    if (remaining.length === 0) {
      recentIdByTabRef.current.delete(tabId);
      thumbnailTaskGenRef.current++;
      thumbnailQueueRef.current?.dispose();
      useDocStore.setState({ tabs: [], activeId: '', pdfDoc: null, thumbnails: [], ...VIEW_RESET });
      return;
    }

    if (tabId !== activeDocId) {
      recentIdByTabRef.current.delete(tabId);
      useDocStore.setState((state) => ({ tabs: state.tabs.filter((d) => d.id !== tabId) }));
      return;
    }

    // Closing the tab on screen: show the last remaining one, and remove this one in the same update
    const nextActive = remaining[remaining.length - 1];
    if (await handleSwitchDocumentTab(nextActive.id, tabId)) recentIdByTabRef.current.delete(tabId);
  };

  // Files opened from outside the app (Windows Explorer via the desktop host, or the installed PWA's
  // file association) arrive through the platform layer.
  useEffect(
    () =>
      platform.onExternalFileOpen((file) =>
        openNewDocumentTab(file.bytes, file.name, { fullPath: file.fullPath, handle: file.handle })
      ),
    [platform, openNewDocumentTab]
  );

  // Update interactive AcroForm field values
  const handleUpdateFormField = useCallback(
    (fieldId: string, value: string | boolean) => {
      setDoc.formFields((prev) => {
        const target = prev.find((f) => f.id === fieldId);
        if (!target) return prev;

        if (target.fieldType === 'radio' && value === true) {
          return prev.map((f) => {
            if (f.id === fieldId) return { ...f, value: true };
            if (f.fieldType === 'radio' && f.fieldName === target.fieldName) {
              return { ...f, value: false };
            }
            return f;
          });
        }

        return prev.map((f) => (f.id === fieldId ? { ...f, value } : f));
      });

      try {
        pdfDoc?.annotationStorage?.setValue(fieldId, { value });
      } catch {
        // ignore annotationStorage errors
      }
    },
    [pdfDoc]
  );

  // Reset all interactive form fields to empty/unchecked
  const handleClearAllFormFields = () => {
    setDoc.formFields((prev) =>
      prev.map((f) => ({
        ...f,
        value: f.fieldType === 'checkbox' || f.fieldType === 'radio' ? false : '',
      }))
    );
    showToast(
      lang === 'ar'
        ? 'تم تفريغ جميع الحقول التفاعلية'
        : 'All interactive form fields cleared'
    );
  };

  // Annotation Mutation Helpers with Undo/Redo
  const pushHistory = (nextAnnotations: PdfAnnotation[]) => {
    setDoc.undoStack((prev) => [...prev.slice(-25), annotations]);
    setDoc.redoStack([]);
    setDoc.annotations(nextAnnotations);
  };

  const handleAddAnnotation = (ann: PdfAnnotation) => {
    pushHistory([...annotations, ann]);
  };

  const handleUpdateAnnotation = useCallback(
    (id: string, patch: Partial<PdfAnnotation>) => {
      setDoc.annotations((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
    },
    []
  );

  const handleDeleteAnnotation = (id: string) => {
    pushHistory(annotations.filter((a) => a.id !== id));
    if (selectedAnnotationId === id) setView.selectedAnnotationId(null);
    showToast(lang === 'ar' ? 'تم حذف العنصر' : 'Item deleted');
  };

  const handleDuplicateAnnotation = (id: string) => {
    const target = annotations.find((a) => a.id === id);
    if (!target) return;
    const copy: PdfAnnotation = {
      ...target,
      id: `ann_${Date.now()}`,
      // drawings made of points move with their box, otherwise the copy would sit on the original
      ...moveAnnotationPatch(
        target,
        Math.min(1 - target.width, target.x + 0.03),
        Math.min(1 - target.height, target.y + 0.03)
      ),
      createdAt: Date.now(),
    };
    pushHistory([...annotations, copy]);
    setView.selectedAnnotationId(copy.id);
    showToast(lang === 'ar' ? 'تم تكرار العنصر' : 'Item duplicated');
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setDoc.redoStack((prev) => [...prev, annotations]);
    setDoc.undoStack((prev) => prev.slice(0, -1));
    setDoc.annotations(previous);
    setView.selectedAnnotationId(null);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setDoc.undoStack((prev) => [...prev, annotations]);
    setDoc.redoStack((prev) => prev.slice(0, -1));
    setDoc.annotations(next);
    setView.selectedAnnotationId(null);
  };

  // Quick 1-Click Form Fillers (Checkmark ✓, Cross ✗, Today's Date)
  const handleQuickInsertSymbolOrDate = (kind: 'check' | 'cross' | 'date') => {
    const todayStr = new Date().toLocaleDateString(lang === 'ar' ? 'ar-SA' : 'en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const textVal = kind === 'check' ? '✓' : kind === 'cross' ? '✗' : todayStr;
    const colorVal =
      kind === 'check' ? '#16a34a' : kind === 'cross' ? '#dc2626' : '#0f172a';
    const w = kind === 'date' ? 0.22 : 0.06;
    const h = 0.055;

    const newAnn: PdfAnnotation = {
      id: `ann_${Date.now()}`,
      pageNumber: currentPage,
      type: 'text',
      x: 0.5 - w / 2,
      y: 0.5 - h / 2,
      width: w,
      height: h,
      color: colorVal,
      backgroundColor: 'transparent',
      opacity: 1,
      strokeWidth: 2,
      fontSize: kind === 'date' ? 16 : 26,
      text: textVal,
      createdAt: Date.now(),
    };
    handleAddAnnotation(newAnn);
    setView.selectedAnnotationId(newAnn.id);
    setUi.activeTool('select');
    showToast(
      lang === 'ar'
        ? 'تمت الإضافة! اسحب العنصر للمكان المطلوب على الورقة'
        : 'Added! Drag the item to position it on the page'
    );
  };

  // Open PDF files with the native dialog when the platform has one (so "save" can write back to them),
  // otherwise with the standard <input type=file>.
  const handleTriggerOpenFilePicker = async () => {
    const opened = await platform.openFiles();
    if (opened === 'unsupported') {
      newTabFileInputRef.current?.click();
      return;
    }
    for (const file of opened) {
      await openNewDocumentTab(file.bytes, file.name, { handle: file.handle });
    }
  };

  // Open 1 or Multiple PDF Files into Tabs from <input type="file"> or Drag-and-Drop
  const handleOpenFilesIntoTabs = async (files: FileList) => {
    let openedCount = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i] as File & { path?: string };
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        const buffer = await file.arrayBuffer();
        await openNewDocumentTab(new Uint8Array(buffer), file.name, {
          fullPath: file.path || undefined,
        });
        openedCount++;
      }
    }
    if (openedCount > 1) {
      showToast(
        lang === 'ar'
          ? `تم فتح ${openedCount} ملفات PDF في تبويبات!`
          : `Opened ${openedCount} PDF files in tabs!`
      );
    } else if (openedCount === 0) {
      showToast(
        lang === 'ar' ? 'الرجاء اختيار ملف بصيغة PDF' : 'Please select a valid PDF file'
      );
    }
  };

  const handleCreateBlankPdf = async () => {
    const bytes = await createBlankPdfDocumentBytes();
    await openNewDocumentTab(
      bytes,
      lang === 'ar' ? 'مستند-جديد-فارغ.pdf' : 'New-Blank-Document.pdf'
    );
    setUi.activeTab('edit');
    showToast(
      lang === 'ar' ? 'تم إنشاء صفحة PDF بيضاء جديدة' : 'Created new blank PDF document'
    );
  };

  const handleLoadSampleDocument = async () => {
    const bytes = await createSamplePdfBytes();
    await openNewDocumentTab(
      bytes,
      lang === 'ar' ? 'نموذج-استمارة-تفاعلية.pdf' : 'Sample-Interactive-Form.pdf'
    );
  };

  // ==================== MULTIPLE SAVE OPTIONS (OVERWRITE, SAVE AS, SAVE COPY) ====================
  const buildFinalPdfBytes = async (): Promise<Uint8Array | null> => {
    if (!pdfBytes) return null;
    return await exportFlattenedPdfBytes(
      pdfBytes,
      annotations,
      formFields,
      watermark,
      pageNumbers,
      metadata
    );
  };

  // Builds the final bytes and re-opens them before anything is written: if the result is not a
  // complete PDF with the same page count, we stop here and the original file is never touched.
  const buildVerifiedPdfBytes = async (): Promise<Uint8Array | null> => {
    const bytes = await buildFinalPdfBytes();
    if (!bytes) return null;
    await verifyPdfOutput(bytes, pdfDoc?.numPages);
    return bytes;
  };

  const saveErrorMessage = (err: unknown, arFallback: string, enFallback: string): string => {
    if (err instanceof InvalidPdfOutputError) {
      return lang === 'ar'
        ? 'تعذّر إنشاء ملف PDF سليم، لم يتم حفظ أي شيء والملف الأصلي كما هو'
        : 'Could not build a valid PDF. Nothing was saved and your original file is untouched';
    }
    return lang === 'ar' ? arFallback : enFallback;
  };

  // Option 1: Save Overwrite directly over the original file.
  // The in-memory document (`pdfBytes`) and its edit state (annotations, form fields, watermark,
  // page numbers, undo history) stay exactly as they are: every save is rebuilt from the clean
  // original plus the current edits. Replacing `pdfBytes` with the saved (flattened) bytes would
  // stamp the watermark / page numbers / field values a second time on the next save and throw
  // away the user's ability to keep editing or undo.
  const handleSaveOverwriteOriginal = async () => {
    if (!pdfBytes) return;
    const signatureAtSave = editSignature({ pdfBytes, annotations, formFields, watermark, pageNumbers, metadata });
    setUi.isExporting(true);
    try {
      const finalBytes = await buildVerifiedPdfBytes();
      if (!finalBytes) return;

      const result = await platform.saveOverwrite(finalBytes, { desktopFilePath, fileHandle }, fileName);
      if (result.status === 'cancelled') return;

      if (result.handle) setDoc.fileHandle(result.handle);
      markActiveTabSaved(signatureAtSave);
      const savedName = result.name || fileName;
      showToast(
        result.how === 'overwrite'
          ? lang === 'ar'
            ? `تم الحفظ فوق الملف الأصلي مباشرة (${fileName}) ✓`
            : `Saved directly over original file (${fileName}) ✓`
          : result.how === 'picker'
          ? lang === 'ar'
            ? `تم حفظ التعديلات على الملف (${savedName}) ✓`
            : `Saved changes to (${savedName}) ✓`
          : lang === 'ar'
          ? `تم حفظ الملف بنفس الاسم الأصلي (${fileName}) ✓`
          : `Saved file as (${fileName}) ✓`
      );
    } catch (err) {
      console.error('Save overwrite error:', err);
      showToast(saveErrorMessage(err, 'حدث خطأ أثناء حفظ الملف', 'Error saving PDF file'));
    } finally {
      setUi.isExporting(false);
    }
  };

  // Option 2: Save As (Choose new location / filename)
  const handleSaveAsNewFile = async () => {
    if (!pdfBytes) return;
    const signatureAtSave = editSignature({ pdfBytes, annotations, formFields, watermark, pageNumbers, metadata });
    setUi.isExporting(true);
    try {
      const finalBytes = await buildVerifiedPdfBytes();
      if (!finalBytes) return;

      const result = await platform.saveAs(finalBytes, fileName);
      if (result.status === 'cancelled') return;

      if (result.handle) setDoc.fileHandle(result.handle);
      if (result.name) setDoc.fileName(result.name);
      markActiveTabSaved(signatureAtSave);
      showToast(
        result.how === 'picker'
          ? lang === 'ar'
            ? `تم حفظ الملف باسم "${result.name}" بنجاح ✓`
            : `Saved file as "${result.name}" ✓`
          : lang === 'ar'
          ? 'تم حفظ الملف بنجاح ✓'
          : 'File saved successfully ✓'
      );
    } catch (err) {
      console.error('Save as error:', err);
      showToast(saveErrorMessage(err, 'حدث خطأ أثناء الحفظ باسم', 'Error during Save As'));
    } finally {
      setUi.isExporting(false);
    }
  };

  // Option 3: Save Modified Copy (-معدل.pdf / -modified.pdf)
  const handleSaveAndDownloadPdf = async () => {
    if (!pdfBytes) return;
    setUi.isExporting(true);
    try {
      const finalBytes = await buildVerifiedPdfBytes();
      if (!finalBytes) return;
      const cleanName = (fileName || 'Document').replace(/\.pdf$/i, '');
      const suffix = lang === 'ar' ? '-معدل.pdf' : '-modified.pdf';
      platform.download(finalBytes, `${cleanName}${suffix}`);
      showToast(
        lang === 'ar'
          ? 'تم تنزيل نسخة PDF معدلة بكامل الحقول والتعديلات ✓'
          : 'Downloaded modified PDF copy with all fields & edits ✓'
      );
    } catch (err) {
      console.error('Export error:', err);
      showToast(saveErrorMessage(err, 'حدث خطأ أثناء تصدير الملف', 'Error exporting PDF'));
    } finally {
      setUi.isExporting(false);
    }
  };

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
          handleSaveAsNewFile();
        } else {
          handleSaveOverwriteOriginal();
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
        handleDeleteAnnotation(selectedAnnotationId);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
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
    handleAddAnnotation(newAnn);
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

  // Page Organization Operations
  const handleRotatePage = async (pageNum: number, delta: 90 | -90) => {
    if (!pdfBytes) return;
    const updated = await rotatePageBytes(pdfBytes, pageNum, delta);
    setDoc.annotations((prev) => rotateAnnotationsForPage(prev, pageNum, delta));
    setDoc.formFields((prev) => rotateFormFieldsForPage(prev, pageNum, delta));
    await reloadCurrentTabBytes(updated);
    showToast(lang === 'ar' ? `تم تدوير الصفحة ${pageNum}` : `Rotated page ${pageNum}`);
  };

  const handleRotateAllPages = async (delta: 90 | -90) => {
    if (!pdfBytes) return;
    const updated = await rotateAllPagesBytes(pdfBytes, delta);
    setDoc.annotations((prev) => {
      let next = prev;
      for (let p = 1; p <= totalPages; p++) {
        next = rotateAnnotationsForPage(next, p, delta);
      }
      return next;
    });
    setDoc.formFields((prev) => {
      let next = prev;
      for (let p = 1; p <= totalPages; p++) {
        next = rotateFormFieldsForPage(next, p, delta);
      }
      return next;
    });
    await reloadCurrentTabBytes(updated);
    showToast(lang === 'ar' ? 'تم تدوير جميع صفحات المستند' : 'Rotated all pages');
  };

  const handleDeletePage = async (pageNum: number) => {
    if (!pdfBytes) return;
    try {
      const updated = await deletePageBytes(pdfBytes, pageNum);
      setDoc.annotations((prev) =>
        prev
          .filter((a) => a.pageNumber !== pageNum)
          .map((a) => (a.pageNumber > pageNum ? { ...a, pageNumber: a.pageNumber - 1 } : a))
      );
      setDoc.formFields((prev) =>
        prev
          .filter((f) => f.pageNumber !== pageNum)
          .map((f) => (f.pageNumber > pageNum ? { ...f, pageNumber: f.pageNumber - 1 } : f))
      );
      await reloadCurrentTabBytes(updated);
      showToast(lang === 'ar' ? `تم حذف الصفحة ${pageNum}` : `Deleted page ${pageNum}`);
    } catch (err) {
      showToast(err instanceof Error && err.message ? err.message : 'Error');
    }
  };

  const handleDuplicatePage = async (pageNum: number) => {
    if (!pdfBytes) return;
    const updated = await duplicatePageBytes(pdfBytes, pageNum);
    setDoc.annotations((prev) => remapAnnotationsOnPageDuplicate(prev, pageNum));
    setDoc.formFields((prev) => remapAnnotationsOnPageDuplicate(prev, pageNum));
    await reloadCurrentTabBytes(updated);
    showToast(lang === 'ar' ? `تم تكرار الصفحة ${pageNum}` : `Duplicated page ${pageNum}`);
  };

  const handleMovePage = async (fromPage: number, toPage: number) => {
    if (!pdfBytes) return;
    const updated = await movePageBytes(pdfBytes, fromPage, toPage);
    setDoc.annotations((prev) => remapAnnotationsOnPageMove(prev, fromPage, toPage));
    setDoc.formFields((prev) => remapAnnotationsOnPageMove(prev, fromPage, toPage));
    await reloadCurrentTabBytes(updated);
    jumpToPage(toPage);
    showToast(
      lang === 'ar'
        ? `تم نقل الصفحة ${fromPage} إلى موضع ${toPage}`
        : `Moved page ${fromPage} to ${toPage}`
    );
  };

  const handleInsertBlankPage = async (afterPage: number) => {
    if (!pdfBytes) return;
    const updated = await insertBlankPageBytes(pdfBytes, afterPage);
    setDoc.annotations((prev) => remapAnnotationsOnPageInsert(prev, afterPage));
    setDoc.formFields((prev) => remapAnnotationsOnPageInsert(prev, afterPage));
    await reloadCurrentTabBytes(updated);
    jumpToPage(afterPage + 1);
    showToast(lang === 'ar' ? 'تم إضافة صفحة بيضاء جديدة' : 'Inserted blank page');
  };

  const handleMergeFiles = async (files: FileList) => {
    if (!pdfBytes) return;
    const extraBuffers: Uint8Array[] = [];
    for (let i = 0; i < files.length; i++) {
      const buf = await files[i].arrayBuffer();
      extraBuffers.push(new Uint8Array(buf));
    }
    const pagesBefore = totalPages;
    const merged = await mergePdfFilesBytes(pdfBytes, extraBuffers);

    // The merged-in pages may carry form fields: find them so they can be filled like the rest.
    // Their ids come from other files and could clash with ours, so they get their own prefix.
    const mergedDoc = await loadPdfJsDocument(merged, useVectorFontEngine);
    try {
      const incoming = (await extractAllFormFields(mergedDoc, pagesBefore + 1)).map((f) => ({
        ...f,
        id: `merged_${Date.now().toString(36)}_${f.id}`,
      }));
      if (incoming.length > 0) {
        setDoc.formFields((prev) => [...prev, ...incoming]);
      }
    } finally {
      await destroyPdfDocument(mergedDoc);
    }
    await reloadCurrentTabBytes(merged);
    showToast(
      lang === 'ar' ? `تم دمج ${files.length} ملف بنجاح!` : `Merged ${files.length} PDF files!`
    );
  };

  const handleExtractPages = async (pageNums: number[]) => {
    if (!pdfBytes) return;
    setUi.isExporting(true);
    try {
      // The extracted pages are a new document: build it from those pages of the original, carry over the
      // edits that sit on them (renumbered to their new position), then export it like any other document.
      // So the watermark and page numbers are drawn for the new document ("1 / 3"), not the old one ("5 / 20").
      const valid = pageNums.filter((n) => n >= 1 && n <= totalPages);
      const pagesOnly = await extractPagesBytes(pdfBytes, pageNums);
      const extracted = await exportFlattenedPdfBytes(
        pagesOnly,
        remapAnnotationsOnPagesExtract(annotations, pageNums),
        remapAnnotationsOnPagesExtract(formFields, pageNums),
        watermark,
        pageNumbers,
        metadata
      );
      await verifyPdfOutput(extracted, valid.length);
      platform.download(extracted, `${(fileName || 'Document').replace(/\.pdf$/i, '')}-extracted.pdf`);
      showToast(
        lang === 'ar'
          ? 'تم استخراج وتحميل الصفحات المحددة بنجاح!'
          : 'Extracted selected pages successfully!'
      );
    } catch (err) {
      showToast(err instanceof Error && err.message ? err.message : 'Error');
    } finally {
      setUi.isExporting(false);
    }
  };

  const handleExportCurrentPagePng = async () => {
    if (!pdfDoc) return;
    const dataUrl = await renderPageThumbnail(pdfDoc, currentPage, 1600);
    platform.download(dataUrl, `${(fileName || 'Document').replace(/\.pdf$/i, '')}-page-${currentPage}.png`);
    showToast(
      lang === 'ar'
        ? `تم حفظ الصفحة ${currentPage} كصورة عالية الدقة`
        : `Saved page ${currentPage} as high-res PNG`
    );
  };

  const handlePrintPdf = async () => {
    if (!pdfBytes) return;
    setUi.isExporting(true);
    try {
      const finalBytes = await buildFinalPdfBytes();
      if (!finalBytes) return;
      platform.print(finalBytes);
    } finally {
      setUi.isExporting(false);
    }
  };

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
          createBlank: handleCreateBlankPdf,
          loadSample: handleLoadSampleDocument,
          saveOverwrite: handleSaveOverwriteOriginal,
          saveAs: handleSaveAsNewFile,
          saveCopy: handleSaveAndDownloadPdf,
          exportPagePng: handleExportCurrentPagePng,
          print: handlePrintPdf,
          openRecent: handleOpenRecentFile,
          clearRecent: async () => {
            await clearAllRecentFiles();
            refreshRecentFiles();
          },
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
          onRemoveRecent={async (id) => {
            await removeRecentFileRecord(id);
            refreshRecentFiles();
          }}
          onClearRecent={async () => {
            await clearAllRecentFiles();
            refreshRecentFiles();
          }}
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
              rotateCurrentPage: () => handleRotatePage(currentPage, 90),
              print: handlePrintPdf,
              openSignature: () => setUi.isSignatureModalOpen(true),
              openStamp: () => setUi.isStampModalOpen(true),
              quickInsert: handleQuickInsertSymbolOrDate,
              pickImage: () => imageUploadInputRef.current?.click(),
              undo: handleUndo,
              redo: handleRedo,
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
              onToggleHighlight={() => setUi.highlightFormFields(!highlightFormFields)}
              canClear={!isViewOnlyLocked}
              onClearAll={handleClearAllFormFields}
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
                  onChangeWatermark={setDoc.watermark}
                  pageNumbers={pageNumbers}
                  onChangePageNumbers={setDoc.pageNumbers}
                  metadata={metadata}
                  onChangeMetadata={setDoc.metadata}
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
                    onClose={() => setUi.showThumbnailsSidebar(false)}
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
                    onUpdateFormField={handleUpdateFormField}
                    selectedAnnotationId={
                      activeTab === 'read' || isViewOnlyLocked ? null : selectedAnnotationId
                    }
                    onSelectAnnotation={(id) => {
                      if (activeTab !== 'read' && !isViewOnlyLocked) {
                        setView.selectedAnnotationId(id);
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
                setView.scale(computeFitScaleForWidth(basePageWidth, pageViewMode));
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
