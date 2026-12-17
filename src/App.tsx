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
  AppLanguage,
  AppWorkspaceTab,
  PageViewMode,
  PdfAnnotation,
  PdfFormField,
  DocSnapshot,
  ToolType,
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
import { AppMenuBar, type MenuId } from './components/AppMenuBar';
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

/** Chrome's "install this app" event: not part of the standard DOM typings. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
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

  // Language ('ar' | 'en') persisted in localStorage
  const [lang, setLang] = useState<AppLanguage>(() => {
    const saved = localStorage.getItem('uts_pdf_lang');
    return saved === 'en' ? 'en' : 'ar';
  });

  // Page View Mode ('continuous' | 'single' | 'two-page') — continuous by default for smooth scrolling!
  const [pageViewMode, setPageViewMode] = useState<PageViewMode>(() => {
    const saved = localStorage.getItem('uts_pdf_view_mode');
    if (saved === 'single' || saved === 'two-page' || saved === 'continuous') {
      return saved;
    }
    return 'continuous';
  });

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

  // Native Desktop Menus & Save Options Dropdowns
  const [openMenuId, setOpenMenuId] = useState<MenuId | null>(null);

  // Presentation / Slideshow & Fullscreen & About Modal state
  const [isPresentationOpen, setIsPresentationOpen] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState<boolean>(false);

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

  // UI & Navigation state
  const [activeTab, setActiveTab] = useState<AppWorkspaceTab>('read');
  const [isViewOnlyLocked, setIsViewOnlyLocked] = useState<boolean>(false);
  const [activeTool, setActiveTool] = useState<ToolType>('select');
  const [defaultColor] = useState<string>('#1d4ed8');
  const [showThumbnailsSidebar, setShowThumbnailsSidebar] = useState<boolean>(
    () => window.innerWidth >= 1150
  );
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [nightPaperMode, setNightPaperMode] = useState<boolean>(false);
  const [isDraggingFileOver, setIsDraggingFileOver] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  // Modals state
  const [isSignatureModalOpen, setIsSignatureModalOpen] = useState<boolean>(false);
  const [isStampModalOpen, setIsStampModalOpen] = useState<boolean>(false);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState<boolean>(false);
  const [isPageTextModalOpen, setIsPageTextModalOpen] = useState<boolean>(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(() => !navigator.onLine);

  // Search state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([]);
  const [showSearchBar, setShowSearchBar] = useState<boolean>(false);

  // Native Interactive Form Fields (AcroForm) + Custom Annotations + Undo/Redo History
  const [formFields, setFormFields] = useState<PdfFormField[]>([]);
  const [highlightFormFields, setHighlightFormFields] = useState<boolean>(true);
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

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3400);
  }, []);

  // Sync language direction & attribute on <html> without triggering browser translate popup
  useEffect(() => {
    localStorage.setItem('uts_pdf_lang', lang);
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
    document.documentElement.setAttribute('translate', 'no');
  }, [lang]);

  // Persist pageViewMode
  useEffect(() => {
    localStorage.setItem('uts_pdf_view_mode', pageViewMode);
  }, [pageViewMode]);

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

  // Close top menus when clicking outside
  useEffect(() => {
    if (!openMenuId) return;
    const closeMenu = () => setOpenMenuId(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, [openMenuId]);

  // Track Fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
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
      setCurrentPage(clamped);
      setPageInputText(String(clamped));
      setScrollToPageSignal({ page: clamped, seq: Date.now() + Math.random() });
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
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => {
      setIsOffline(true);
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
  }, [showToast, lang]);

  const handleTriggerNativeInstall = async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice?.outcome === 'accepted') {
      setDeferredInstallPrompt(null);
      setIsInstallModalOpen(false);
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
      showToast,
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
      showToast,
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
    setIsExporting(true);
    try {
      const finalBytes = await buildVerifiedPdfBytes();
      if (!finalBytes) return;

      const result = await platform.saveOverwrite(finalBytes, { desktopFilePath, fileHandle }, fileName);
      if (result.status === 'cancelled') return;

      if (result.handle) setFileHandle(result.handle);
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
      setIsExporting(false);
    }
  };

  // Option 2: Save As (Choose new location / filename)
  const handleSaveAsNewFile = async () => {
    if (!pdfBytes) return;
    const signatureAtSave = editSignature({ pdfBytes, annotations, formFields, watermark, pageNumbers, metadata });
    setIsExporting(true);
    try {
      const finalBytes = await buildVerifiedPdfBytes();
      if (!finalBytes) return;

      const result = await platform.saveAs(finalBytes, fileName);
      if (result.status === 'cancelled') return;

      if (result.handle) setFileHandle(result.handle);
      if (result.name) setFileName(result.name);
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
      setIsExporting(false);
    }
  };

  // Option 3: Save Modified Copy (-معدل.pdf / -modified.pdf)
  const handleSaveAndDownloadPdf = async () => {
    if (!pdfBytes) return;
    setIsExporting(true);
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
      setIsExporting(false);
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
          setIsPresentationOpen(true);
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
        void handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        void handleRedo();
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
        setIsAutoFit(false);
        const delta = e.deltaY < 0 ? 0.1 : -0.1;
        setScale((s) => Math.max(0.35, Math.min(2.6, +(s + delta).toFixed(2))));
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

  // Page Organization Operations
  const handleRotatePage = async (pageNum: number, delta: 90 | -90) => {
    if (!pdfBytes) return;
    const updated = await rotatePageBytes(pdfBytes, pageNum, delta);
    recordHistory({ pdfBytes, annotations, formFields });
    setAnnotations((prev) => rotateAnnotationsForPage(prev, pageNum, delta));
    setFormFields((prev) => rotateFormFieldsForPage(prev, pageNum, delta));
    await reloadCurrentTabBytes(updated);
    showToast(lang === 'ar' ? `تم تدوير الصفحة ${pageNum}` : `Rotated page ${pageNum}`);
  };

  const handleRotateAllPages = async (delta: 90 | -90) => {
    if (!pdfBytes) return;
    const updated = await rotateAllPagesBytes(pdfBytes, delta);
    recordHistory({ pdfBytes, annotations, formFields });
    setAnnotations((prev) => {
      let next = prev;
      for (let p = 1; p <= totalPages; p++) {
        next = rotateAnnotationsForPage(next, p, delta);
      }
      return next;
    });
    setFormFields((prev) => {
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
      recordHistory({ pdfBytes, annotations, formFields });
      setAnnotations((prev) =>
        prev
          .filter((a) => a.pageNumber !== pageNum)
          .map((a) => (a.pageNumber > pageNum ? { ...a, pageNumber: a.pageNumber - 1 } : a))
      );
      setFormFields((prev) =>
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
    recordHistory({ pdfBytes, annotations, formFields });
    setAnnotations((prev) => remapAnnotationsOnPageDuplicate(prev, pageNum));
    setFormFields((prev) => remapAnnotationsOnPageDuplicate(prev, pageNum));
    await reloadCurrentTabBytes(updated);
    showToast(lang === 'ar' ? `تم تكرار الصفحة ${pageNum}` : `Duplicated page ${pageNum}`);
  };

  const handleMovePage = async (fromPage: number, toPage: number) => {
    if (!pdfBytes) return;
    const updated = await movePageBytes(pdfBytes, fromPage, toPage);
    recordHistory({ pdfBytes, annotations, formFields });
    setAnnotations((prev) => remapAnnotationsOnPageMove(prev, fromPage, toPage));
    setFormFields((prev) => remapAnnotationsOnPageMove(prev, fromPage, toPage));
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
    recordHistory({ pdfBytes, annotations, formFields });
    setAnnotations((prev) => remapAnnotationsOnPageInsert(prev, afterPage));
    setFormFields((prev) => remapAnnotationsOnPageInsert(prev, afterPage));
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
    recordHistory({ pdfBytes, annotations, formFields });

    // The merged-in pages may carry form fields: find them so they can be filled like the rest.
    // Their ids come from other files and could clash with ours, so they get their own prefix.
    const mergedDoc = await loadPdfJsDocument(merged, useVectorFontEngine);
    try {
      const incoming = (await extractAllFormFields(mergedDoc, pagesBefore + 1)).map((f) => ({
        ...f,
        id: `merged_${Date.now().toString(36)}_${f.id}`,
      }));
      if (incoming.length > 0) {
        setFormFields((prev) => [...prev, ...incoming]);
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
    setIsExporting(true);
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
      setIsExporting(false);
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
    setIsExporting(true);
    try {
      const finalBytes = await buildFinalPdfBytes();
      if (!finalBytes) return;
      platform.print(finalBytes);
    } finally {
      setIsExporting(false);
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
          toggleFullscreen: handleToggleFullscreen,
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
              onZoomOut={() => {
                setIsAutoFit(false);
                setScale((s) => Math.max(0.35, +(s - 0.12).toFixed(2)));
              }}
              onZoomIn={() => {
                setIsAutoFit(false);
                setScale((s) => Math.min(2.6, +(s + 0.12).toFixed(2)));
              }}
              onFitWidth={() => {
                setIsAutoFit(true);
                setScale(computeFitScaleForWidth(basePageWidth, pageViewMode));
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
        onTriggerNativeInstall={handleTriggerNativeInstall}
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
