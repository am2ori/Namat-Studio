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
import {
  PageViewMode,
  PdfAnnotation,
  PdfFormField,
  DocSnapshot,
  WatermarkSettings,
  PageNumberSettings,
  PdfDocumentMetadata,
  SearchMatch,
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
import {
  canRedo,
  canUndo,
  emptyHistory,
  recordChange,
  redoHistory,
  undoHistory,
  type History,
} from './state/history';

import { editSignature, hasUnsavedChanges } from './services/dirtyState';
import { ToastHost, DropOverlay } from './components/ToastHost';
import {
  showToast,
  toggleFullscreen,
  triggerNativeInstall,
  uiActions,
  useUiStore,
} from './state/uiStore';
import { useUiEffects } from './state/useUiEffects';
import { toolHintText } from './services/toolHints';
import { useSaveActions } from './hooks/useSaveActions';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { usePageOperations } from './hooks/usePageOperations';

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

/** The PDF bytes a history entry keeps alive (annotation-only entries share the live document's). */
const historyBytesOf = (snapshot: DocSnapshot): Uint8Array => snapshot.pdfBytes;

const DEFAULT_WATERMARK: WatermarkSettings = {
  enabled: false,
  text: '',
  color: '#2563eb',
  opacity: 0.16,
  fontSize: 48,
  diagonal: true,
};

const DEFAULT_PAGE_NUMBERS: PageNumberSettings = {
  enabled: false,
  position: 'bottom-center',
  format: 'arabic',
};

export function App() {
  // Everything that depends on the environment (dialogs, saving, printing, files opened from outside).
  const platform = getPlatform();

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

  // Programmatic scroll signal for continuous mode
  const [scrollToPageSignal, setScrollToPageSignal] = useState<{
    page: number;
    seq: number;
  } | null>(null);
  const [pageInputText, setPageInputText] = useState<string>('1');

  // Recent Files History from IndexedDB
  const [recentFiles, setRecentFiles] = useState<RecentPdfFileMeta[]>([]);
  // Which exact PDF bytes are already stored in IndexedDB per recent file, so moving between pages
  // only rewrites the small record instead of the whole PDF.
  const persistedRecentBytesRef = useRef<Map<string, Uint8Array>>(new Map());
  // tab id -> key of that file in "Recent files" (path on disk, or name + fingerprint of the opened bytes).
  // Fixed when the tab opens, so renaming ("Save as") or editing the PDF never creates a second entry.
  const recentIdByTabRef = useRef<Map<string, string>>(new Map());

  // Multi-Document Tabs State
  const [openDocs, setOpenDocs] = useState<OpenPdfDocumentTab[]>([]);
  const [activeDocId, setActiveDocId] = useState<string>('');

  // Active Document Live State
  const [fileName, setFileName] = useState<string>('');
  const [desktopFilePath, setDesktopFilePath] = useState<string | undefined>(undefined);
  const [fileHandle, setFileHandle] = useState<WritableFileHandle | undefined>(undefined);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [basePageWidth, setBasePageWidth] = useState<number>(595.28);
  const [scale, setScale] = useState<number>(1);
  const [isAutoFit, setIsAutoFit] = useState<boolean>(true);
  const [useVectorFontEngine] = useState<boolean>(false);
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const [thumbnailEpoch, setThumbnailEpoch] = useState<number>(0);
  const [pagesTextMap, setPagesTextMap] = useState<Map<number, string>>(new Map());

  // Navigation state
  const [defaultColor] = useState<string>('#1d4ed8');

  // Search state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([]);
  const [searchFocusRequest, setSearchFocusRequest] = useState<number>(0);

  // Native Interactive Form Fields (AcroForm) + Custom Annotations + Undo/Redo History
  const [formFields, setFormFields] = useState<PdfFormField[]>([]);
  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [history, setHistory] = useState<History<DocSnapshot>>(() => emptyHistory());
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);

  // Document-level enhancements for active document
  const [watermark, setWatermark] = useState<WatermarkSettings>(DEFAULT_WATERMARK);
  const [pageNumbers, setPageNumbers] = useState<PageNumberSettings>(DEFAULT_PAGE_NUMBERS);
  const [metadata, setMetadata] = useState<PdfDocumentMetadata>({
    title: '',
    author: `${APP_AUTHOR} (${APP_WEBSITE_LABEL})`,
    subject: '',
    keywords: 'PDF, UTS Studio',
  });

  // The document as it is right now, readable from callbacks that must not depend on it (drag updates).
  const liveDocRef = useRef<DocSnapshot | null>(null);
  liveDocRef.current = pdfBytes ? { pdfBytes, annotations, formFields } : null;

  /**
   * Remembers `before` so the change about to happen can be undone. Changes with the same `key` that
   * follow each other quickly (typing, dragging) become one undo step.
   */
  const recordHistory = useCallback((before: DocSnapshot | null, key?: string) => {
    if (!before) return;
    const now = Date.now();
    setHistory((h) => recordChange(h, before, { key, now, bytesOf: historyBytesOf }));
  }, []);

  const imageUploadInputRef = useRef<HTMLInputElement | null>(null);
  const newTabFileInputRef = useRef<HTMLInputElement | null>(null);
  const mainViewportRef = useRef<HTMLElement | null>(null);
  const thumbnailTaskGenRef = useRef<number>(0);
  const thumbnailQueueRef = useRef<ThumbnailQueue | null>(null);

  // Sync pageInputText whenever currentPage changes
  useEffect(() => {
    setPageInputText(String(currentPage));
  }, [currentPage]);

  // Load Recent Files from IndexedDB on startup
  const refreshRecentFiles = useCallback(async () => {
    const list = await getAllRecentFiles();
    setRecentFiles(list);
  }, []);

  useEffect(() => {
    refreshRecentFiles();
  }, [refreshRecentFiles]);

  // Programmatic jump to a specific page (scrolls smoothly in continuous mode)
  const jumpToPage = useCallback(
    (targetPage: number) => {
      const clamped = Math.max(1, Math.min(totalPages, Math.round(targetPage)));
      setCurrentPage(clamped);
      setPageInputText(String(clamped));
      setScrollToPageSignal({ page: clamped, seq: Date.now() + Math.random() });
    },
    [totalPages]
  );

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
        setScale(computeFitScaleForWidth(basePageWidth, pageViewMode));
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
        setBasePageWidth(vp.width);
        if (isAutoFit) {
          setScale(computeFitScaleForWidth(vp.width, pageViewMode));
        }
      })
      .catch(() => {});
  }, [pdfDoc, currentPage, isAutoFit, pageViewMode, computeFitScaleForWidth]);

  // Keep active tab synced inside openDocs array whenever active state changes
  useEffect(() => {
    if (!activeDocId || !pdfBytes) return;
    setOpenDocs((prev) =>
      prev.map((doc) =>
        doc.id === activeDocId
          ? {
              ...doc,
              fileName,
              desktopFilePath,
              fileHandle,
              pdfBytes,
              currentPage,
              totalPages,
              annotations,
              formFields,
              history,
              watermark,
              pageNumbers,
              metadata,
            }
          : doc
      )
    );
  }, [
    activeDocId,
    fileName,
    desktopFilePath,
    fileHandle,
    pdfBytes,
    currentPage,
    totalPages,
    annotations,
    formFields,
    history,
    watermark,
    pageNumbers,
    metadata,
  ]);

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

    setThumbnails(new Array(doc.numPages).fill(''));
    setPagesTextMap(new Map());

    const queue = new ThumbnailQueue(
      (pageNumber) => renderPageThumbnail(doc, pageNumber, 180),
      (pageNumber, dataUrl) => {
        if (thumbnailTaskGenRef.current !== genId) return;
        setThumbnails((prev) => {
          if (prev.length !== doc.numPages || prev[pageNumber - 1] === dataUrl) return prev;
          const next = prev.slice();
          next[pageNumber - 1] = dataUrl;
          return next;
        });
      }
    );
    thumbnailQueueRef.current = queue;
    setThumbnailEpoch(genId);
    queue.request(1); // the first page is always needed (recent files card)

    const isStale = () => thumbnailTaskGenRef.current !== genId;
    const textMap = await extractAllPagesText(doc, {
      shouldCancel: isStale,
      onProgress: (partial) => {
        if (!isStale()) setPagesTextMap(new Map(partial));
      },
    });
    if (!isStale()) setPagesTextMap(textMap);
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
    async (bytes: Uint8Array, vectorFontMode = useVectorFontEngine): Promise<boolean> => {
      try {
        const doc = await loadPdfJsDocument(bytes, vectorFontMode);
        const firstPage = await doc.getPage(Math.min(currentPage, doc.numPages));
        const vp = firstPage.getViewport({ scale: 1 });

        setPdfBytes(bytes);
        setPdfDoc(doc);
        setTotalPages(doc.numPages);
        setCurrentPage((prev) => Math.min(Math.max(1, prev), doc.numPages));
        setBasePageWidth(vp.width);
        if (isAutoFit) {
          setScale(computeFitScaleForWidth(vp.width, pageViewMode));
        }

        populateThumbnailsAndText(doc);
        return true;
      } catch (err) {
        console.error('Failed to reload PDF bytes:', err);
        showToast(lang === 'ar' ? 'تعذر تحديث صفحات الملف' : 'Failed to reload PDF pages');
        return false;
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
          history: emptyHistory(),
          watermark: { ...DEFAULT_WATERMARK },
          pageNumbers: { ...DEFAULT_PAGE_NUMBERS },
          metadata: initialMeta,
          savedSignature,
        };

        const recId =
          options?.recentId ||
          (await makeRecentFileId({ desktopFilePath: options?.fullPath, fileName: name, bytes }));
        recentIdByTabRef.current.set(newTabId, recId);

        setOpenDocs((prev) => [...prev, newTab]);
        setActiveDocId(newTabId);
        setFileName(name);
        setDesktopFilePath(options?.fullPath);
        setFileHandle(options?.handle);
        setPdfBytes(bytes);
        setPdfDoc(doc);
        setTotalPages(doc.numPages);
        setCurrentPage(startPage);
        setPageInputText(String(startPage));
        setBasePageWidth(vp.width);
        setScale(computeFitScaleForWidth(vp.width, pageViewMode));
        setIsAutoFit(true);
        setAnnotations(initialAnns);
        setFormFields(extractedFields);
        setHistory(emptyHistory());
        setSelectedAnnotationId(null);
        setWatermark({ ...DEFAULT_WATERMARK });
        setPageNumbers({ ...DEFAULT_PAGE_NUMBERS });
        setMetadata(initialMeta);
        setSearchQuery('');
        setSearchMatches([]);

        if (startPage > 1) {
          setTimeout(() => {
            setScrollToPageSignal({ page: startPage, seq: Date.now() });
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

  // Switch between open Document Tabs
  const handleSwitchDocumentTab = async (tabId: string) => {
    if (tabId === activeDocId) return;
    const target = openDocs.find((d) => d.id === tabId);
    if (!target) return;

    try {
      const doc = await loadPdfJsDocument(target.pdfBytes, useVectorFontEngine);
      const page = await doc.getPage(Math.min(target.currentPage, doc.numPages));
      const vp = page.getViewport({ scale: 1 });

      setActiveDocId(target.id);
      setFileName(target.fileName);
      setDesktopFilePath(target.desktopFilePath);
      setFileHandle(target.fileHandle);
      setPdfBytes(target.pdfBytes);
      setPdfDoc(doc);
      setTotalPages(doc.numPages);
      setCurrentPage(target.currentPage);
      setPageInputText(String(target.currentPage));
      setBasePageWidth(vp.width);
      setScale(computeFitScaleForWidth(vp.width, pageViewMode));
      setAnnotations(target.annotations);
      setFormFields(target.formFields || []);
      setHistory(target.history);
      setWatermark(target.watermark);
      setPageNumbers(target.pageNumbers);
      setMetadata(target.metadata);
      setSelectedAnnotationId(null);
      setSearchQuery('');
      setSearchMatches([]);

      populateThumbnailsAndText(doc);
    } catch (err) {
      console.error('Error switching tab:', err);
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

  // Remember that the active tab's current edits are on disk now
  const markActiveTabSaved = useCallback(
    (signature: string) => {
      setOpenDocs((prev) => prev.map((d) => (d.id === activeDocId ? { ...d, savedSignature: signature } : d)));
    },
    [activeDocId]
  );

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
    recentIdByTabRef.current.delete(tabId);

    if (remaining.length === 0) {
      setOpenDocs([]);
      setActiveDocId('');
      setPdfBytes(null);
      setPdfDoc(null);
      setFileName('');
      setDesktopFilePath(undefined);
      setFileHandle(undefined);
      thumbnailTaskGenRef.current++;
      thumbnailQueueRef.current?.dispose();
      setThumbnails([]);
      setAnnotations([]);
      setFormFields([]);
      setHistory(emptyHistory());
      setSelectedAnnotationId(null);
      return;
    }

    setOpenDocs(remaining);
    if (tabId === activeDocId) {
      const nextActive = remaining[remaining.length - 1];
      await handleSwitchDocumentTab(nextActive.id);
    }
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
      recordHistory(liveDocRef.current, `field:${fieldId}`);
      setFormFields((prev) => {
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
    [pdfDoc, recordHistory]
  );

  // Reset all interactive form fields to empty/unchecked
  const handleClearAllFormFields = () => {
    recordHistory(liveDocRef.current);
    setFormFields((prev) =>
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
    recordHistory(liveDocRef.current);
    setAnnotations(nextAnnotations);
  };

  const handleAddAnnotation = (ann: PdfAnnotation) => {
    pushHistory([...annotations, ann]);
  };

  const handleUpdateAnnotation = useCallback(
    (id: string, patch: Partial<PdfAnnotation>) => {
      recordHistory(liveDocRef.current, `ann:${id}`); // dragging / typing = one undo step
      setAnnotations((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
    },
    [recordHistory]
  );

  const handleDeleteAnnotation = (id: string) => {
    pushHistory(annotations.filter((a) => a.id !== id));
    if (selectedAnnotationId === id) setSelectedAnnotationId(null);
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
    setSelectedAnnotationId(copy.id);
    showToast(lang === 'ar' ? 'تم تكرار العنصر' : 'Item duplicated');
  };

  // Puts a history snapshot back on screen. A page operation replaced the PDF itself, so the old one
  // is loaded again first; if that fails nothing changes and the caller keeps the history as it was.
  const applySnapshot = async (snapshot: DocSnapshot): Promise<boolean> => {
    if (snapshot.pdfBytes !== pdfBytes && !(await reloadCurrentTabBytes(snapshot.pdfBytes))) return false;
    setAnnotations(snapshot.annotations);
    setFormFields(snapshot.formFields);
    setSelectedAnnotationId(null);
    return true;
  };

  const handleUndo = async () => {
    const current = liveDocRef.current;
    const step = current && undoHistory(history, current);
    if (!step) return;
    setHistory(step.history);
    if (!(await applySnapshot(step.state))) setHistory(history);
  };

  const handleRedo = async () => {
    const current = liveDocRef.current;
    const step = current && redoHistory(history, current);
    if (!step) return;
    setHistory(step.history);
    if (!(await applySnapshot(step.state))) setHistory(history);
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
    setSelectedAnnotationId(newAnn.id);
    setActiveTool('select');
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
    setActiveTab('edit');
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

  const zoomBy = (delta: number) => {
    setIsAutoFit(false);
    setScale((s) => Math.max(0.35, Math.min(2.6, +(s + delta).toFixed(2))));
  };

  const fitWidth = () => {
    setIsAutoFit(true);
    setScale(computeFitScaleForWidth(basePageWidth, pageViewMode));
  };

  const cycleDocumentTab = (direction: 1 | -1) => {
    if (openDocs.length < 2) return;
    const index = openDocs.findIndex((d) => d.id === activeDocId);
    void handleSwitchDocumentTab(openDocs[(index + direction + openDocs.length) % openDocs.length].id);
  };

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
          setSearchFocusRequest((n) => n + 1);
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
    setSelectedAnnotationId(newAnn.id);
    setActiveTool('select');
    setActiveTab('edit');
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
    setSearchQuery(q);
    const results = findSearchMatches(q, pagesTextMap);
    setSearchMatches(results);
    if (results.length > 0) {
      jumpToPage(results[0].pageNumber);
    }
  };

  // The text index fills in progressively on long documents: keep the visible matches in step with it
  // (without jumping the page again).
  useEffect(() => {
    setSearchMatches(findSearchMatches(searchQuery, pagesTextMap));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagesTextMap]);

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
          clearRecent: async () => {
            await clearAllRecentFiles();
            refreshRecentFiles();
          },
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
          onRemoveRecent={async (id) => {
            await removeRecentFileRecord(id);
            refreshRecentFiles();
          }}
          onClearRecent={async () => {
            await clearAllRecentFiles();
            refreshRecentFiles();
          }}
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
              onQueryChange={handleRunSearch}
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
