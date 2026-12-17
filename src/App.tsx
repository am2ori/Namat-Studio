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
  FileUp,
  Download,
  BookOpen,
  Edit3,
  Layers,
  Sparkles,
  ZoomIn,
  ZoomOut,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronsRight,
  ChevronsLeft,
  RotateCw,
  Undo2,
  Redo2,
  Type,
  Highlighter,
  PenTool,
  Eraser,
  Square,
  Circle,
  ArrowLeft,
  MessageSquare,
  Feather,
  Stamp,
  Image as ImageIcon,
  Search,
  Moon,
  Sun,
  Eye,
  PanelRight,
  Printer,
  FilePlus2,
  CheckCircle2,
  MousePointer,
  Hand,
  Maximize2,
  Minimize2,
  Lock,
  Unlock,
  FileText,
  Plus,
  Copy,
  Calendar,
  RotateCcw,
  X,
  Presentation,
  Save,
  FolderOpen,
  Clock,
  Trash2,
  Globe,
  ScrollText,
  Columns,
  FileCheck,
  Info,
  Smartphone,
} from 'lucide-react';
import {
  AppLanguage,
  AppWorkspaceTab,
  PageViewMode,
  PdfAnnotation,
  PdfFormField,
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
  rotatePageBytes,
  rotateAllPagesBytes,
  rotateAnnotationsForPage,
  rotateFormFieldsForPage,
  remapAnnotationsOnPageMove,
  remapAnnotationsOnPageDuplicate,
  remapAnnotationsOnPageInsert,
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
} from './services/recentFilesDb';
import { getTranslations } from './i18n/translations';
import { APP_VERSION, APP_AUTHOR, APP_WEBSITE, APP_WEBSITE_LABEL } from './version';
import { PdfPageWorkspace } from './components/PdfPageWorkspace';
import { LazyThumbFrame } from './components/LazyThumbFrame';
import { lazyModal } from './components/lazyModal';
import { UpdateBanner } from './components/UpdateBanner';
import { ThumbnailQueue } from './services/thumbnailQueue';
import { hostFetch, isDesktopHost } from './services/desktopHost';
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
  // Language ('ar' | 'en') persisted in localStorage
  const [lang, setLang] = useState<AppLanguage>(() => {
    const saved = localStorage.getItem('uts_pdf_lang');
    return saved === 'en' ? 'en' : 'ar';
  });
  const t = getTranslations(lang);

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

  // Native Desktop Menus & Save Options Dropdowns
  const [openMenuId, setOpenMenuId] = useState<
    'file' | 'view' | 'edit' | 'pages' | 'slideshow' | 'saveDropdown' | null
  >(null);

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
  const [fileHandle, setFileHandle] = useState<any>(undefined);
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
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<any>(null);
  const [isOffline, setIsOffline] = useState<boolean>(() => !navigator.onLine);

  // Search state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([]);
  const [showSearchBar, setShowSearchBar] = useState<boolean>(false);

  // Native Interactive Form Fields (AcroForm) + Custom Annotations + Undo/Redo History
  const [formFields, setFormFields] = useState<PdfFormField[]>([]);
  const [highlightFormFields, setHighlightFormFields] = useState<boolean>(true);
  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [undoStack, setUndoStack] = useState<PdfAnnotation[][]>([]);
  const [redoStack, setRedoStack] = useState<PdfAnnotation[][]>([]);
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

  const imageUploadInputRef = useRef<HTMLInputElement | null>(null);
  const newTabFileInputRef = useRef<HTMLInputElement | null>(null);
  const mainViewportRef = useRef<HTMLElement | null>(null);
  const loadedDesktopFileIdsRef = useRef<Set<number>>(new Set());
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
      setDeferredInstallPrompt(e);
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
              undoStack,
              redoStack,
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
    undoStack,
    redoStack,
    watermark,
    pageNumbers,
    metadata,
  ]);

  const firstThumbnail = thumbnails[0];

  // Update recent file entry when user navigates pages or edits annotations/fields
  useEffect(() => {
    if (!activeDocId || !pdfBytes || !fileName) return;
    const timer = window.setTimeout(async () => {
      const recId = desktopFilePath || `file_${fileName}`;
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
    async (bytes: Uint8Array, vectorFontMode = useVectorFontEngine) => {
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
      } catch (err) {
        console.error('Failed to reload PDF bytes:', err);
        showToast(lang === 'ar' ? 'تعذر تحديث صفحات الملف' : 'Failed to reload PDF pages');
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
        handle?: any;
        initialPage?: number;
        restoredAnnotations?: PdfAnnotation[];
        restoredFormFields?: PdfFormField[];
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
        setUndoStack([]);
        setRedoStack([]);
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
        const recId = options?.fullPath || `file_${name}`;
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
        (rec.desktopFilePath && d.desktopFilePath === rec.desktopFilePath) ||
        d.fileName === rec.fileName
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
      setUndoStack(target.undoStack);
      setRedoStack(target.redoStack);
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
      const ok = window.confirm(
        lang === 'ar'
          ? `في الملف «${name}» تعديلات غير محفوظة. هل تريد إغلاقه وفقدانها؟`
          : `"${name}" has unsaved changes. Close it and lose them?`
      );
      if (!ok) return;
    }
    const remaining = openDocs.filter((d) => d.id !== tabId);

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
      setUndoStack([]);
      setRedoStack([]);
      setSelectedAnnotationId(null);
      return;
    }

    setOpenDocs(remaining);
    if (tabId === activeDocId) {
      const nextActive = remaining[remaining.length - 1];
      await handleSwitchDocumentTab(nextActive.id);
    }
  };

  // Poll desktop host for any PDF files opened via Windows Explorer
  useEffect(() => {
    // Only the Windows desktop host provides a token; in a browser / PWA there is nothing to poll.
    if (!isDesktopHost()) return;
    let active = true;

    const checkPendingDesktopFiles = async () => {
      try {
        const res = await hostFetch(`/api/pending-files?t=${Date.now()}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const files: Array<{ id: number; fileName: string; fullPath?: string }> = await res.json();
        if (!Array.isArray(files) || files.length === 0) return;

        for (const item of files) {
          if (!active) return;
          if (loadedDesktopFileIdsRef.current.has(item.id)) continue;
          loadedDesktopFileIdsRef.current.add(item.id);

          const bytesRes = await hostFetch(`/api/file-bytes?id=${item.id}&t=${Date.now()}`, {
            cache: 'no-store',
          });
          if (bytesRes.ok) {
            const buf = await bytesRes.arrayBuffer();
            if (active && buf.byteLength > 0) {
              await openNewDocumentTab(new Uint8Array(buf), item.fileName || 'Document.pdf', {
                fullPath: item.fullPath,
              });
            }
          }
        }
      } catch {
        // Running in standard browser mode without desktop host
      }
    };

    checkPendingDesktopFiles();
    const interval = setInterval(checkPendingDesktopFiles, 900);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [openNewDocumentTab]);

  // Also support PWA LaunchQueue (when user opens a .pdf file via installed PWA on Windows/macOS/Android)
  useEffect(() => {
    const lq = (window as any).launchQueue;
    if (!lq || typeof lq.setConsumer !== 'function') return;
    lq.setConsumer(async (launchParams: any) => {
      if (!launchParams?.files || !launchParams.files.length) return;
      for (const handle of launchParams.files) {
        try {
          const file: File = await handle.getFile();
          const buf = await file.arrayBuffer();
          await openNewDocumentTab(new Uint8Array(buf), file.name, { handle });
        } catch {
          // ignore
        }
      }
    });
  }, [openNewDocumentTab]);

  // Update interactive AcroForm field values
  const handleUpdateFormField = useCallback(
    (fieldId: string, value: string | boolean) => {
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
    [pdfDoc]
  );

  // Reset all interactive form fields to empty/unchecked
  const handleClearAllFormFields = () => {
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
    setUndoStack((prev) => [...prev.slice(-25), annotations]);
    setRedoStack([]);
    setAnnotations(nextAnnotations);
  };

  const handleAddAnnotation = (ann: PdfAnnotation) => {
    pushHistory([...annotations, ann]);
  };

  const handleUpdateAnnotation = useCallback(
    (id: string, patch: Partial<PdfAnnotation>) => {
      setAnnotations((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
    },
    []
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
      x: Math.min(1 - target.width, target.x + 0.03),
      y: Math.min(1 - target.height, target.y + 0.03),
      createdAt: Date.now(),
    };
    pushHistory([...annotations, copy]);
    setSelectedAnnotationId(copy.id);
    showToast(lang === 'ar' ? 'تم تكرار العنصر' : 'Item duplicated');
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setRedoStack((prev) => [...prev, annotations]);
    setUndoStack((prev) => prev.slice(0, -1));
    setAnnotations(previous);
    setSelectedAnnotationId(null);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((prev) => [...prev, annotations]);
    setRedoStack((prev) => prev.slice(0, -1));
    setAnnotations(next);
    setSelectedAnnotationId(null);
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

  // Open PDF File using File System Access API when available (enables direct Save Overwrite in browser!) or standard input fallback
  const handleTriggerOpenFilePicker = async () => {
    if ('showOpenFilePicker' in window) {
      try {
        const handles = await (window as any).showOpenFilePicker({
          multiple: true,
          types: [
            {
              description: 'PDF Documents',
              accept: { 'application/pdf': ['.pdf'] },
            },
          ],
        });
        if (handles && handles.length > 0) {
          for (const handle of handles) {
            const file: File = await handle.getFile();
            const buf = await file.arrayBuffer();
            await openNewDocumentTab(new Uint8Array(buf), file.name, { handle });
          }
          return;
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    newTabFileInputRef.current?.click();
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
      const finalBytes = await buildFinalPdfBytes();
      if (!finalBytes) return;

      // 1. If opened via Windows Desktop Host with a known disk path, overwrite directly via `/api/save-overwrite`
      if (desktopFilePath) {
        const res = await hostFetch(
          `/api/save-overwrite?path=${encodeURIComponent(desktopFilePath)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/pdf' },
            body: finalBytes,
          }
        );
        if (res.ok) {
          markActiveTabSaved(signatureAtSave);
          showToast(
            lang === 'ar'
              ? `تم الحفظ فوق الملف الأصلي مباشرة (${fileName}) ✓`
              : `Saved directly over original file (${fileName}) ✓`
          );
          return;
        }
      }

      // 2. If opened via File System Access API (`fileHandle`), write directly in place
      if (fileHandle && typeof fileHandle.createWritable === 'function') {
        const writable = await fileHandle.createWritable();
        await writable.write(finalBytes);
        await writable.close();
        markActiveTabSaved(signatureAtSave);
        showToast(
          lang === 'ar'
            ? `تم الحفظ فوق الملف الأصلي مباشرة (${fileName}) ✓`
            : `Saved directly over original file (${fileName}) ✓`
        );
        return;
      }

      // 3. Otherwise, open Save As picker (if supported) with exact original filename
      if ('showSaveFilePicker' in window) {
        const saveHandle = await (window as any).showSaveFilePicker({
          suggestedName: fileName || 'document.pdf',
          types: [
            {
              description: 'PDF Document',
              accept: { 'application/pdf': ['.pdf'] },
            },
          ],
        });
        const writable = await saveHandle.createWritable();
        await writable.write(finalBytes);
        await writable.close();
        setFileHandle(saveHandle);
        markActiveTabSaved(signatureAtSave);
        showToast(
          lang === 'ar'
            ? `تم حفظ التعديلات على الملف (${saveHandle.name || fileName}) ✓`
            : `Saved changes to (${saveHandle.name || fileName}) ✓`
        );
        return;
      }

      // 4. Fallback: download with the exact original filename
      const blob = new Blob([finalBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName || 'document.pdf';
      a.click();
      URL.revokeObjectURL(url);
      markActiveTabSaved(signatureAtSave);
      showToast(
        lang === 'ar'
          ? `تم حفظ الملف بنفس الاسم الأصلي (${fileName}) ✓`
          : `Saved file as (${fileName}) ✓`
      );
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      console.error('Save overwrite error:', err);
      showToast(lang === 'ar' ? 'حدث خطأ أثناء حفظ الملف' : 'Error saving PDF file');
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
      const finalBytes = await buildFinalPdfBytes();
      if (!finalBytes) return;

      if ('showSaveFilePicker' in window) {
        const saveHandle = await (window as any).showSaveFilePicker({
          suggestedName: fileName || 'document.pdf',
          types: [
            {
              description: 'PDF Document',
              accept: { 'application/pdf': ['.pdf'] },
            },
          ],
        });
        const writable = await saveHandle.createWritable();
        await writable.write(finalBytes);
        await writable.close();
        setFileHandle(saveHandle);
        if (saveHandle.name) setFileName(saveHandle.name);
        markActiveTabSaved(signatureAtSave);
        showToast(
          lang === 'ar'
            ? `تم حفظ الملف باسم "${saveHandle.name}" بنجاح ✓`
            : `Saved file as "${saveHandle.name}" ✓`
        );
        return;
      }

      const blob = new Blob([finalBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName || 'document.pdf';
      a.click();
      URL.revokeObjectURL(url);
      markActiveTabSaved(signatureAtSave);
      showToast(lang === 'ar' ? 'تم حفظ الملف بنجاح ✓' : 'File saved successfully ✓');
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      showToast(lang === 'ar' ? 'حدث خطأ أثناء الحفظ باسم' : 'Error during Save As');
    } finally {
      setIsExporting(false);
    }
  };

  // Option 3: Save Modified Copy (-معدل.pdf / -modified.pdf)
  const handleSaveAndDownloadPdf = async () => {
    if (!pdfBytes) return;
    setIsExporting(true);
    try {
      const finalBytes = await buildFinalPdfBytes();
      if (!finalBytes) return;
      const blob = new Blob([finalBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const cleanName = (fileName || 'Document').replace(/\.pdf$/i, '');
      const suffix = lang === 'ar' ? '-معدل.pdf' : '-modified.pdf';
      a.download = `${cleanName}${suffix}`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(
        lang === 'ar'
          ? 'تم تنزيل نسخة PDF معدلة بكامل الحقول والتعديلات ✓'
          : 'Downloaded modified PDF copy with all fields & edits ✓'
      );
    } catch (err) {
      console.error('Export error:', err);
      showToast(lang === 'ar' ? 'حدث خطأ أثناء تصدير الملف' : 'Error exporting PDF');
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
    setAnnotations((prev) => rotateAnnotationsForPage(prev, pageNum, delta));
    setFormFields((prev) => rotateFormFieldsForPage(prev, pageNum, delta));
    await reloadCurrentTabBytes(updated);
    showToast(lang === 'ar' ? `تم تدوير الصفحة ${pageNum}` : `Rotated page ${pageNum}`);
  };

  const handleRotateAllPages = async (delta: 90 | -90) => {
    if (!pdfBytes) return;
    const updated = await rotateAllPagesBytes(pdfBytes, delta);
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
    } catch (err: any) {
      showToast(err.message || 'Error');
    }
  };

  const handleDuplicatePage = async (pageNum: number) => {
    if (!pdfBytes) return;
    const updated = await duplicatePageBytes(pdfBytes, pageNum);
    setAnnotations((prev) => remapAnnotationsOnPageDuplicate(prev, pageNum));
    setFormFields((prev) => remapAnnotationsOnPageDuplicate(prev, pageNum));
    await reloadCurrentTabBytes(updated);
    showToast(lang === 'ar' ? `تم تكرار الصفحة ${pageNum}` : `Duplicated page ${pageNum}`);
  };

  const handleMovePage = async (fromPage: number, toPage: number) => {
    if (!pdfBytes) return;
    const updated = await movePageBytes(pdfBytes, fromPage, toPage);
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
    const merged = await mergePdfFilesBytes(pdfBytes, extraBuffers);
    await reloadCurrentTabBytes(merged);
    showToast(
      lang === 'ar' ? `تم دمج ${files.length} ملف بنجاح!` : `Merged ${files.length} PDF files!`
    );
  };

  const handleExtractPages = async (pageNums: number[]) => {
    if (!pdfBytes) return;
    try {
      const extracted = await extractPagesBytes(pdfBytes, pageNums);
      const blob = new Blob([extracted], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(fileName || 'Document').replace(/\.pdf$/i, '')}-extracted.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(
        lang === 'ar'
          ? 'تم استخراج وتحميل الصفحات المحددة بنجاح!'
          : 'Extracted selected pages successfully!'
      );
    } catch (err: any) {
      showToast(err.message || 'Error');
    }
  };

  const handleExportCurrentPagePng = async () => {
    if (!pdfDoc) return;
    const dataUrl = await renderPageThumbnail(pdfDoc, currentPage, 1600);
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${(fileName || 'Document').replace(/\.pdf$/i, '')}-page-${currentPage}.png`;
    a.click();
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
      const blob = new Blob([finalBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const printWindow = window.open(url, '_blank');
      if (printWindow) {
        printWindow.addEventListener('load', () => {
          printWindow.print();
          URL.revokeObjectURL(url); // the document is already loaded in that window
        });
      } else {
        URL.revokeObjectURL(url); // popup blocked: nothing will ever use it
      }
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

      {/* ==================== 1. NATIVE DESKTOP MENU BAR ==================== */}
      <div className="bg-slate-900 text-slate-100 border-b border-slate-800 px-2.5 py-1 flex items-center justify-between gap-2 text-xs z-40 shrink-0">
        <div className="flex items-center gap-1 min-w-0">
          {/* Unified App Icon + Brand + Version Badge (Matches Taskbar & PDF File Icon!) */}
          <button
            type="button"
            onClick={() => setIsAboutModalOpen(true)}
            className="flex items-center gap-1.5 pe-2 ps-1 py-0.5 rounded-lg hover:bg-slate-800 transition shrink-0"
            title={`${t.welcomeTitle} v${APP_VERSION} — ${APP_AUTHOR} (${APP_WEBSITE_LABEL})`}
          >
            <img src="/icon.svg" alt="UTS PDF" className="w-5 h-5 rounded-md shadow-sm shrink-0" />
            <span className="font-black text-xs text-white whitespace-nowrap">UTS PDF</span>
            <span className="px-1.5 py-0.2 rounded bg-blue-600/30 border border-blue-500/40 text-blue-300 text-[10px] font-mono font-bold">
              v{APP_VERSION}
            </span>
          </button>

          <div className="h-4 w-px bg-slate-800 mx-0.5 shrink-0" />

          {/* FILE MENU */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setOpenMenuId((prev) => (prev === 'file' ? null : 'file'))}
              className={`px-2.5 py-1 rounded-md font-bold whitespace-nowrap transition ${
                openMenuId === 'file' ? 'bg-slate-700 text-white' : 'hover:bg-slate-800 text-slate-200'
              }`}
            >
              {t.menuFile}
            </button>
            {openMenuId === 'file' && (
              <div className="absolute top-full mt-1 start-0 w-72 sm:w-80 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 py-1.5 z-50">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuId(null);
                    handleTriggerOpenFilePicker();
                  }}
                  className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
                >
                  <span className="flex items-center gap-2.5">
                    <FolderOpen className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>{t.openPdfFile}</span>
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono shrink-0">Ctrl+O</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuId(null);
                    handleCreateBlankPdf();
                  }}
                  className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{t.newBlankPdf}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuId(null);
                    handleLoadSampleDocument();
                  }}
                  className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                >
                  <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>{t.openSampleForm}</span>
                </button>

                {pdfDoc && (
                  <>
                    <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
                        handleSaveOverwriteOriginal();
                      }}
                      className="w-full px-3.5 py-2 text-start hover:bg-emerald-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-extrabold text-emerald-700 dark:text-emerald-400 whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2.5">
                        <Save className="w-4 h-4 shrink-0" />
                        <span>{t.saveOverwrite}</span>
                      </span>
                      <span className="text-[10px] font-mono shrink-0">Ctrl+S</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
                        handleSaveAsNewFile();
                      }}
                      className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2.5">
                        <FileCheck className="w-4 h-4 text-blue-600 shrink-0" />
                        <span>{t.saveAs}</span>
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono shrink-0">Ctrl+Shift+S</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
                        handleSaveAndDownloadPdf();
                      }}
                      className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                    >
                      <Download className="w-4 h-4 text-indigo-600 shrink-0" />
                      <span>{t.saveCopy}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
                        handleExportCurrentPagePng();
                      }}
                      className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                    >
                      <ImageIcon className="w-4 h-4 text-purple-600 shrink-0" />
                      <span>{t.exportPagePng}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
                        handlePrintPdf();
                      }}
                      className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2.5">
                        <Printer className="w-4 h-4 text-slate-600 shrink-0" />
                        <span>{t.printDoc}</span>
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono shrink-0">Ctrl+P</span>
                    </button>
                  </>
                )}

                {/* Recent Files inside File Menu */}
                <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                <div className="px-3.5 py-1 flex items-center justify-between text-[11px] font-extrabold text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Clock className="w-3 h-3" />
                    {t.recentFilesTitle}
                  </span>
                  {recentFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        await clearAllRecentFiles();
                        refreshRecentFiles();
                      }}
                      className="text-red-500 hover:underline text-[10px]"
                    >
                      {t.clearRecentFiles}
                    </button>
                  )}
                </div>

                <div className="max-h-44 overflow-y-auto">
                  {recentFiles.length === 0 ? (
                    <div className="px-3.5 py-2 text-[11px] text-slate-400">{t.noRecentFiles}</div>
                  ) : (
                    recentFiles.slice(0, 8).map((rec) => (
                      <button
                        key={rec.id}
                        type="button"
                        onClick={() => {
                          setOpenMenuId(null);
                          handleOpenRecentFile(rec);
                        }}
                        className="w-full px-3.5 py-1.5 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs font-bold"
                      >
                        <span className="truncate">{rec.fileName}</span>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {rec.totalPages} {t.pagesUnit}
                        </span>
                      </button>
                    ))
                  )}
                </div>

                {pdfDoc && (
                  <>
                    <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
                        handleCloseDocumentTab(null, activeDocId);
                      }}
                      className="w-full px-3.5 py-2 text-start hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 flex items-center gap-2.5 font-bold whitespace-nowrap"
                    >
                      <X className="w-4 h-4 shrink-0" />
                      <span>{t.closeCurrentTab}</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* VIEW MENU — Wide w-72 sm:w-80 and whitespace-nowrap so items NEVER wrap or squish! */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setOpenMenuId((prev) => (prev === 'view' ? null : 'view'))}
              className={`px-2.5 py-1 rounded-md font-bold whitespace-nowrap transition ${
                openMenuId === 'view' ? 'bg-slate-700 text-white' : 'hover:bg-slate-800 text-slate-200'
              }`}
            >
              {t.menuView}
            </button>
            {openMenuId === 'view' && (
              <div className="absolute top-full mt-1 start-0 w-72 sm:w-80 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 py-1.5 z-50">
                <div className="px-3.5 py-1 text-[10px] font-extrabold text-slate-400 uppercase whitespace-nowrap">
                  {t.viewModeTitle}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPageViewMode('continuous');
                    setOpenMenuId(null);
                  }}
                  className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
                >
                  <span className="flex items-center gap-2.5">
                    <ScrollText className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>{t.continuousScroll}</span>
                  </span>
                  {pageViewMode === 'continuous' && (
                    <span className="text-blue-600 font-black shrink-0">✓</span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPageViewMode('single');
                    setOpenMenuId(null);
                  }}
                  className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
                >
                  <span className="flex items-center gap-2.5">
                    <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span>{t.singlePageView}</span>
                  </span>
                  {pageViewMode === 'single' && (
                    <span className="text-blue-600 font-black shrink-0">✓</span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPageViewMode('two-page');
                    setOpenMenuId(null);
                  }}
                  className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
                >
                  <span className="flex items-center gap-2.5">
                    <Columns className="w-4 h-4 text-purple-600 shrink-0" />
                    <span>{t.twoPageView}</span>
                  </span>
                  {pageViewMode === 'two-page' && (
                    <span className="text-blue-600 font-black shrink-0">✓</span>
                  )}
                </button>

                <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

                {pdfDoc && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      setIsPresentationOpen(true);
                    }}
                    className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-extrabold text-blue-600 whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2.5">
                      <Presentation className="w-4 h-4 shrink-0" />
                      <span>{t.startSlideshow}</span>
                    </span>
                    <span className="text-[10px] font-mono shrink-0">F5</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuId(null);
                    handleToggleFullscreen();
                  }}
                  className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
                >
                  <span className="flex items-center gap-2.5">
                    <Maximize2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{t.toggleFullscreen}</span>
                  </span>
                  <span className="text-[10px] font-mono shrink-0">F11</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowThumbnailsSidebar((s) => !s);
                    setOpenMenuId(null);
                  }}
                  className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                >
                  <PanelRight className="w-4 h-4 text-slate-600 shrink-0" />
                  <span>{t.toggleSidebar}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setNightPaperMode((n) => !n);
                    setOpenMenuId(null);
                  }}
                  className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                >
                  <Eye className="w-4 h-4 text-amber-500 shrink-0" />
                  <span>{t.nightPaper}</span>
                </button>
              </div>
            )}
          </div>

          {/* EDIT & SIGN MENU */}
          {pdfDoc && !isViewOnlyLocked && (
            <div className="relative" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setOpenMenuId((prev) => (prev === 'edit' ? null : 'edit'))}
                className={`px-2.5 py-1 rounded-md font-bold whitespace-nowrap transition ${
                  openMenuId === 'edit' ? 'bg-slate-700 text-white' : 'hover:bg-slate-800 text-slate-200'
                }`}
              >
                {t.menuEdit}
              </button>
              {openMenuId === 'edit' && (
                <div className="absolute top-full mt-1 start-0 w-64 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 py-1.5 z-50">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('edit');
                      setActiveTool('text');
                      setOpenMenuId(null);
                    }}
                    className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                  >
                    <Type className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>{t.toolText}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSignatureModalOpen(true);
                      setOpenMenuId(null);
                    }}
                    className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                  >
                    <Feather className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span>{t.toolSignature}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsStampModalOpen(true);
                      setOpenMenuId(null);
                    }}
                    className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                  >
                    <Stamp className="w-4 h-4 text-purple-600 shrink-0" />
                    <span>{t.toolStamp}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('edit');
                      setActiveTool('highlight');
                      setOpenMenuId(null);
                    }}
                    className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                  >
                    <Highlighter className="w-4 h-4 text-amber-500 shrink-0" />
                    <span>{t.toolHighlight}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('edit');
                      setActiveTool('whiteout');
                      setOpenMenuId(null);
                    }}
                    className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                  >
                    <Eraser className="w-4 h-4 text-slate-600 shrink-0" />
                    <span>{t.toolWhiteout}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* SLIDESHOW QUICK TRIGGER IN MENU BAR */}
          {pdfDoc && (
            <button
              type="button"
              onClick={() => setIsPresentationOpen(true)}
              className="px-2.5 py-1 rounded-md font-bold text-emerald-400 hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap transition"
            >
              <Presentation className="w-3.5 h-3.5" />
              <span>{t.menuSlideshow} (F5)</span>
            </button>
          )}

          {/* ABOUT & VERSION MENU BUTTON */}
          <button
            type="button"
            onClick={() => setIsAboutModalOpen(true)}
            className="px-2.5 py-1 rounded-md font-bold text-slate-300 hover:bg-slate-800 hover:text-white flex items-center gap-1 whitespace-nowrap transition"
          >
            <Info className="w-3.5 h-3.5 text-blue-400" />
            <span>{t.menuAbout}</span>
          </button>
        </div>

        {/* Right Side of Native Menu Bar: Creator Credit + Multi-device Install + Language Switcher + Fullscreen + DarkMode */}
        <div className="flex items-center gap-1.5 shrink-0">
          <a
            href={APP_WEBSITE}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-[11px] font-bold whitespace-nowrap transition"
            title={`${APP_AUTHOR} — ${APP_WEBSITE_LABEL}`}
          >
            <span>{APP_AUTHOR}</span>
            <span className="text-blue-400">• {APP_WEBSITE_LABEL}</span>
          </a>

          {/* Multi-device Install Info Button */}
          <button
            type="button"
            onClick={() => setIsInstallModalOpen(true)}
            className="p-1 rounded hover:bg-slate-800 text-slate-300 transition"
            title={t.installOnDevicesBtn}
          >
            <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
          </button>

          {/* Language Toggle (العربية / EN) */}
          <button
            type="button"
            onClick={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
            className="flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-blue-600/20 hover:bg-blue-600/40 text-blue-300 border border-blue-500/30 font-extrabold text-[11px] whitespace-nowrap transition"
            title={lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}
          >
            <Globe className="w-3 h-3" />
            <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
          </button>

          {/* Fullscreen F11 */}
          <button
            type="button"
            onClick={handleToggleFullscreen}
            className="p-1 rounded hover:bg-slate-800 text-slate-300 transition"
            title={t.toggleFullscreen}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          {/* Dark Mode */}
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            className="p-1 rounded hover:bg-slate-800 text-slate-300 transition"
            title={t.darkMode}
          >
            {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* ==================== 2. MULTI-DOCUMENT TABS BAR ==================== */}
      {openDocs.length > 0 && (
        <div className="bg-slate-200/90 dark:bg-slate-950 border-b border-slate-300/80 dark:border-slate-800 px-2 pt-1 flex items-center gap-1 overflow-x-auto no-scrollbar z-30 shrink-0">
          {openDocs.map((doc) => {
            const isActive = doc.id === activeDocId;
            const modCount = doc.annotations.length;
            return (
              <div
                key={doc.id}
                onClick={() => handleSwitchDocumentTab(doc.id)}
                className={`group flex items-center gap-1.5 px-3 py-1 rounded-t-lg text-xs font-extrabold cursor-pointer transition border-t border-x max-w-[210px] shrink-0 whitespace-nowrap ${
                  isActive
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 border-slate-300 dark:border-slate-800 shadow-sm'
                    : 'bg-slate-100/70 dark:bg-slate-900/40 text-slate-600 dark:text-slate-400 border-transparent hover:bg-white/60 dark:hover:bg-slate-800/60'
                }`}
              >
                <img src="/icon.svg" alt="" className="w-3.5 h-3.5 rounded-sm shrink-0" />
                <span className="truncate">{doc.fileName}</span>
                {unsavedTabIds.has(doc.id) && (
                  <span
                    data-testid="unsaved-dot"
                    role="img"
                    aria-label={lang === 'ar' ? 'تعديلات غير محفوظة' : 'Unsaved changes'}
                    title={lang === 'ar' ? 'تعديلات غير محفوظة' : 'Unsaved changes'}
                    className="text-amber-500 leading-none"
                  >
                    ●
                  </span>
                )}
                {modCount > 0 && (
                  <span className="px-1.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 text-[10px]">
                    {modCount}
                  </span>
                )}
                <button
                  type="button"
                  onClick={(e) => handleCloseDocumentTab(e, doc.id)}
                  className="p-0.5 rounded hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-950 text-slate-400 transition ms-auto"
                  title={t.closeCurrentTab}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={handleTriggerOpenFilePicker}
            className="flex items-center gap-1 px-2 py-1 mb-0.5 rounded-lg bg-blue-600/10 hover:bg-blue-600/20 text-blue-700 dark:text-blue-300 text-[11px] font-extrabold whitespace-nowrap transition shrink-0"
            title={t.openInNewTab}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t.openInNewTab}</span>
          </button>
        </div>
      )}

      {/* ==================== 3. WELCOME SCREEN (WITH RECENT FILES LIST & COPYRIGHT FOOTER) ==================== */}
      {!pdfDoc ? (
        <div className="flex-1 overflow-y-auto p-4 sm:p-8 flex flex-col items-center">
          <div className="max-w-4xl w-full space-y-6 my-auto">
            {/* Hero Open Card */}
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 shadow-xl border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-center justify-between gap-6">
              <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 text-center sm:text-start">
                <img
                  src="/icon.svg"
                  alt="UTS PDF Studio"
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl shadow-lg shrink-0"
                />
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-600/10 text-blue-600 dark:text-blue-400 text-xs font-extrabold">
                    <span>{t.welcomeTitle}</span>
                    <span className="font-mono">v{APP_VERSION}</span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
                    {t.welcomeTitle}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-xl leading-relaxed">
                    {t.welcomeSub}
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row md:flex-col gap-2.5 w-full md:w-auto shrink-0">
                <button
                  type="button"
                  onClick={handleTriggerOpenFilePicker}
                  className="py-3.5 px-6 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm shadow-lg shadow-blue-600/20 flex items-center justify-center gap-2 whitespace-nowrap transition active:scale-95"
                >
                  <FileUp className="w-5 h-5" />
                  <span>{t.choosePdfBtn}</span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleCreateBlankPdf}
                    className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                  >
                    <Plus className="w-3.5 h-3.5 text-blue-600" />
                    <span>{t.newBlankPdf}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleLoadSampleDocument}
                    className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                  >
                    <FileText className="w-3.5 h-3.5 text-indigo-600" />
                    <span>{t.openSampleForm}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* RECENT FILES SECTION */}
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 shadow-lg border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="w-5 h-5 text-blue-600" />
                  <h3 className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">
                    {t.recentSectionHeader}
                  </h3>
                </div>
                {recentFiles.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      await clearAllRecentFiles();
                      refreshRecentFiles();
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.clearRecentFiles}</span>
                  </button>
                )}
              </div>

              {recentFiles.length === 0 ? (
                <div className="py-8 text-center text-slate-400 text-xs sm:text-sm font-bold border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
                  {t.noRecentFiles}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                  {recentFiles.map((rec) => (
                    <div
                      key={rec.id}
                      onClick={() => handleOpenRecentFile(rec)}
                      className="group relative flex items-center gap-3 p-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 cursor-pointer transition"
                    >
                      <div className="w-12 h-16 rounded-lg bg-white border border-slate-200 dark:border-slate-700 overflow-hidden shrink-0 flex items-center justify-center shadow-sm">
                        {rec.thumbnailDataUrl ? (
                          <img
                            src={rec.thumbnailDataUrl}
                            alt={rec.fileName}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <img src="/icon.svg" alt="" className="w-7 h-7" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-extrabold text-xs text-slate-900 dark:text-white truncate">
                          {rec.fileName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {rec.totalPages} {t.pagesUnit} • {t.lastPageLabel} {rec.lastPage || 1}
                        </p>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          {new Date(rec.lastOpenedAt).toLocaleDateString(
                            lang === 'ar' ? 'ar-SA' : 'en-US'
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.stopPropagation();
                          await removeRecentFileRecord(rec.id);
                          refreshRecentFiles();
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded-lg hover:bg-red-100 text-slate-400 hover:text-red-600 transition shrink-0"
                        title={t.removeFromRecent}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Welcome Screen Footer: Creator Copyright Attribution + Version + Install on Other Devices */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300">
              <div className="flex items-center gap-2">
                <img src="/icon.svg" alt="" className="w-4 h-4 rounded" />
                <span>{t.developedBy}</span>
                <a
                  href={APP_WEBSITE}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-black text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {APP_AUTHOR} ({APP_WEBSITE_LABEL})
                </a>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsInstallModalOpen(true)}
                  className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-extrabold transition"
                >
                  <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{t.installOnDevicesBtn}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsAboutModalOpen(true)}
                  className="px-2.5 py-1 rounded-xl bg-blue-600/10 hover:bg-blue-600/20 text-blue-700 dark:text-blue-300 font-mono text-xs font-extrabold transition"
                >
                  {t.versionLabel} v{APP_VERSION}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* ==================== 4. UNIFIED RESPONSIVE TOOLBAR (NO WRAPPING OR OVERLAP AT ANY WINDOW WIDTH) ==================== */}
          <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-2.5 py-1.5 flex items-center justify-between gap-2 z-30 shadow-sm shrink-0">
            {/* Left/Start: Compact Mode Switcher Pills */}
            {!isViewOnlyLocked ? (
              <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200/80 dark:border-slate-700 shrink-0">
                {[
                  { id: 'read', label: t.tabRead, icon: BookOpen },
                  { id: 'edit', label: t.tabEdit, icon: Edit3 },
                  { id: 'pages', label: t.tabPages, icon: Layers },
                  { id: 'tools', label: t.tabTools, icon: Sparkles },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id as AppWorkspaceTab)}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-extrabold whitespace-nowrap shrink-0 transition ${
                        active
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-extrabold whitespace-nowrap shrink-0">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>{t.btnLockView}</span>
              </div>
            )}

            {/* Center: Horizontally Scrollable Contextual Tools */}
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5 min-w-0 flex-1 justify-start md:justify-center">
              {(activeTab === 'read' || isViewOnlyLocked) && (
                <>
                  {/* Page Layout Switcher Pills (Continuous Scroll / Single / Two-Page) */}
                  <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl shrink-0">
                    <button
                      type="button"
                      onClick={() => setPageViewMode('continuous')}
                      className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap transition ${
                        pageViewMode === 'continuous'
                          ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                      title={t.continuousScroll}
                    >
                      <ScrollText className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'تمرير مستمر' : 'Continuous'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPageViewMode('single')}
                      className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap transition ${
                        pageViewMode === 'single'
                          ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                      title={t.singlePageView}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'صفحة 1' : 'Single'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPageViewMode('two-page')}
                      className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap transition ${
                        pageViewMode === 'two-page'
                          ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                      title={t.twoPageView}
                    >
                      <Columns className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'صفحتان' : '2-Page'}</span>
                    </button>
                  </div>

                  {!isViewOnlyLocked && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('edit');
                        setActiveTool('text');
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold whitespace-nowrap shrink-0 transition"
                    >
                      <Type className="w-3.5 h-3.5" />
                      <span>{t.btnFillAnywhere}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowSearchBar((s) => !s)}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition ${
                      showSearchBar
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>{t.btnSearch}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsPageTextModalOpen(true)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-200 whitespace-nowrap shrink-0 transition"
                  >
                    <Copy className="w-3.5 h-3.5 text-blue-600" />
                    <span>{t.btnCopyText}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRotatePage(currentPage, 90)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-200 whitespace-nowrap shrink-0 transition"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>{t.btnRotate}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintPdf}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-200 whitespace-nowrap shrink-0 transition"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{t.btnPrint}</span>
                  </button>
                </>
              )}

              {activeTab === 'edit' && !isViewOnlyLocked && (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveTool('select')}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition ${
                      activeTool === 'select'
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <MousePointer className="w-3.5 h-3.5" />
                    <span>{t.toolSelect}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTool('hand')}
                    className={`flex items-center gap-1 px-2 py-1 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition ${
                      activeTool === 'hand'
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                    title={t.toolHand}
                  >
                    <Hand className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTool('text')}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition ${
                      activeTool === 'text'
                        ? 'bg-blue-600 text-white'
                        : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    }`}
                  >
                    <Type className="w-3.5 h-3.5" />
                    <span>{t.toolText}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsSignatureModalOpen(true)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 whitespace-nowrap shrink-0 transition"
                  >
                    <Feather className="w-3.5 h-3.5" />
                    <span>{t.toolSignature}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsStampModalOpen(true)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 whitespace-nowrap shrink-0 transition"
                  >
                    <Stamp className="w-3.5 h-3.5" />
                    <span>{t.toolStamp}</span>
                  </button>

                  <div className="flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl shrink-0">
                    <button
                      type="button"
                      onClick={() => handleQuickInsertSymbolOrDate('check')}
                      className="px-2 py-0.5 rounded-lg hover:bg-emerald-100 text-emerald-600 font-black text-xs whitespace-nowrap"
                    >
                      ✓
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickInsertSymbolOrDate('cross')}
                      className="px-2 py-0.5 rounded-lg hover:bg-red-100 text-red-600 font-black text-xs whitespace-nowrap"
                    >
                      ✗
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickInsertSymbolOrDate('date')}
                      className="px-2 py-0.5 rounded-lg hover:bg-blue-100 text-blue-600 font-bold text-xs flex items-center gap-1 whitespace-nowrap"
                    >
                      <Calendar className="w-3 h-3" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveTool('highlight')}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition ${
                      activeTool === 'highlight'
                        ? 'bg-amber-400 text-slate-900'
                        : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    <Highlighter className="w-3.5 h-3.5" />
                    <span>{t.toolHighlight}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTool('pen')}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition ${
                      activeTool === 'pen'
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <PenTool className="w-3.5 h-3.5" />
                    <span>{t.toolPen}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTool('whiteout')}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition ${
                      activeTool === 'whiteout'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    <span>{t.toolWhiteout}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTool('note')}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition ${
                      activeTool === 'note'
                        ? 'bg-yellow-400 text-slate-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>{t.toolNote}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => imageUploadInputRef.current?.click()}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 transition"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>{t.toolImage}</span>
                  </button>

                  <div className="flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveTool('rect')}
                      className={`p-1 rounded-lg ${
                        activeTool === 'rect' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Square className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTool('circle')}
                      className={`p-1 rounded-lg ${
                        activeTool === 'circle' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Circle className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTool('arrow')}
                      className={`p-1 rounded-lg ${
                        activeTool === 'arrow' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={undoStack.length === 0}
                      onClick={handleUndo}
                      className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-35"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={redoStack.length === 0}
                      onClick={handleRedo}
                      className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-35"
                    >
                      <Redo2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Right/End: Primary Actions (Slideshow F5 + Lock View-Only + Open + Multi-Save Split Button) */}
            <div className="flex items-center gap-1.5 shrink-0">
              {/* Slideshow Button */}
              <button
                type="button"
                onClick={() => setIsPresentationOpen(true)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs whitespace-nowrap shadow-sm transition"
                title={t.startSlideshow}
              >
                <Presentation className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{t.btnSlideshow}</span>
              </button>

              {/* Lock View-Only */}
              <button
                type="button"
                onClick={() => {
                  const nextLocked = !isViewOnlyLocked;
                  setIsViewOnlyLocked(nextLocked);
                  if (nextLocked) {
                    setActiveTab('read');
                    setSelectedAnnotationId(null);
                  }
                }}
                className={`p-1.5 rounded-xl font-extrabold text-xs transition shrink-0 ${
                  isViewOnlyLocked
                    ? 'bg-amber-500 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
                title={isViewOnlyLocked ? t.btnLockView : t.btnUnlocked}
              >
                {isViewOnlyLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
              </button>

              {/* Open File */}
              <button
                type="button"
                onClick={handleTriggerOpenFilePicker}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs whitespace-nowrap shadow-sm transition shrink-0"
              >
                <FileUp className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{t.btnOpen}</span>
              </button>

              {/* Split Save Button + Save Options Dropdown */}
              <div className="relative flex items-center shrink-0" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={handleSaveOverwriteOriginal}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-s-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs whitespace-nowrap shadow-sm transition"
                  title={t.saveOverwrite}
                >
                  <Save className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.btnSave}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setOpenMenuId((prev) => (prev === 'saveDropdown' ? null : 'saveDropdown'))
                  }
                  className="px-1.5 py-1.5 rounded-e-xl bg-emerald-700 hover:bg-emerald-800 text-white border-s border-emerald-500 transition"
                  title={t.btnSaveOptions}
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {openMenuId === 'saveDropdown' && (
                  <div className="absolute top-full mt-1 end-0 w-72 sm:w-80 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 py-1.5 z-50">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
                        handleSaveOverwriteOriginal();
                      }}
                      className="w-full px-3.5 py-2 text-start hover:bg-emerald-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-extrabold text-emerald-700 dark:text-emerald-400 text-xs whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2.5">
                        <Save className="w-4 h-4 shrink-0" />
                        <span>{t.saveOverwrite}</span>
                      </span>
                      <span className="text-[10px] font-mono shrink-0">Ctrl+S</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
                        handleSaveAsNewFile();
                      }}
                      className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold text-xs whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2.5">
                        <FileCheck className="w-4 h-4 text-blue-600 shrink-0" />
                        <span>{t.saveAs}</span>
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono shrink-0">Ctrl+Shift+S</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
                        handleSaveAndDownloadPdf();
                      }}
                      className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold text-xs whitespace-nowrap"
                    >
                      <Download className="w-4 h-4 text-indigo-600 shrink-0" />
                      <span>{t.saveCopy}</span>
                    </button>

                    <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
                        handleExportCurrentPagePng();
                      }}
                      className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold text-xs whitespace-nowrap"
                    >
                      <ImageIcon className="w-4 h-4 text-purple-600 shrink-0" />
                      <span>{t.exportPagePng}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ==================== INTERACTIVE ACROFORM FIELDS BANNER ==================== */}
          {formFields.length > 0 && (activeTab === 'read' || activeTab === 'edit') && (
            <div className="bg-indigo-50 dark:bg-indigo-950/80 border-b border-indigo-200 dark:border-indigo-800 px-3 py-1 flex items-center justify-between gap-2 text-xs font-extrabold text-indigo-900 dark:text-indigo-200 z-20 shrink-0 overflow-x-auto no-scrollbar">
              <div className="flex items-center gap-2 whitespace-nowrap">
                <span className="px-2 py-0.5 rounded-lg bg-indigo-600 text-white text-[11px]">
                  {t.interactiveFormBadge} ({formFields.length})
                </span>
                <span>
                  {currentPageFormFieldsCount > 0
                    ? `${t.interactiveFormHint} (${currentPageFormFieldsCount})`
                    : t.interactiveFormHint}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setHighlightFormFields(!highlightFormFields)}
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold border whitespace-nowrap transition ${
                    highlightFormFields
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {highlightFormFields ? t.highlightFieldsOn : t.highlightFieldsOff}
                </button>

                {!isViewOnlyLocked && (
                  <button
                    type="button"
                    onClick={handleClearAllFormFields}
                    className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-red-50 text-red-600 border border-slate-300 dark:border-slate-700 text-[11px] font-bold whitespace-nowrap transition"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{t.clearFields}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ==================== HELPER INSTRUCTION BAR ==================== */}
          {helperBannerText && (
            <div className="bg-blue-600 text-white px-3 py-1 text-xs font-bold flex items-center justify-center gap-2 z-20 shadow-sm shrink-0">
              <span className="truncate">💡 {helperBannerText}</span>
              <button
                type="button"
                onClick={() => setActiveTool('select')}
                className="px-2 py-0.5 rounded-lg bg-white/20 hover:bg-white/30 text-[11px] font-extrabold transition shrink-0"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
            </div>
          )}

          {/* ==================== SEARCH BAR DROPDOWN ==================== */}
          {showSearchBar && (
            <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 py-1.5 flex flex-wrap items-center justify-center gap-2 z-20 shrink-0">
              <div className="relative flex-1 min-w-[200px] max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute end-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => handleRunSearch(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? 'ابحث عن أي كلمة داخل المستند...'
                      : 'Search text across all pages...'
                  }
                  className="w-full pe-9 ps-3 py-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              {searchQuery.trim() && (
                <div className="flex items-center gap-1 text-xs font-bold overflow-x-auto no-scrollbar max-w-full">
                  <span className="text-slate-500 shrink-0">({searchMatches.length}):</span>
                  {searchMatches.map((m, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => jumpToPage(m.pageNumber)}
                      className={`px-2 py-0.5 rounded-lg border transition shrink-0 ${
                        currentPage === m.pageNumber
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {t.pageLabel} {m.pageNumber}
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={() => setShowSearchBar(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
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
                  <div
                    onClick={() => setShowThumbnailsSidebar(false)}
                    className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px] z-30 lg:hidden"
                  />
                )}

                {showThumbnailsSidebar && (
                  <aside className="fixed lg:static top-0 start-0 bottom-0 w-60 sm:w-52 bg-white dark:bg-slate-900 border-e border-slate-200 dark:border-slate-800 flex flex-col z-40 lg:z-20 shadow-2xl lg:shadow-none shrink-0">
                    <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                        {t.menuPages} ({totalPages})
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowThumbnailsSidebar(false)}
                        className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
                      {thumbnails.map((thumb, idx) => {
                        const pNum = idx + 1;
                        const isCurrent = currentPage === pNum;
                        const pageAnnsCount = annotations.filter(
                          (a) => a.pageNumber === pNum
                        ).length;

                        return (
                          <div
                            key={pNum}
                            onClick={() => {
                              jumpToPage(pNum);
                              if (window.innerWidth < 1024) {
                                setShowThumbnailsSidebar(false);
                              }
                            }}
                            className={`group cursor-pointer rounded-xl p-1.5 border-2 transition ${
                              isCurrent
                                ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/40'
                                : 'border-transparent hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50 dark:bg-slate-800/50'
                            }`}
                          >
                            <LazyThumbFrame
                              pageNumber={pNum}
                              hasThumb={!!thumb}
                              requestThumbnail={requestThumbnail}
                              cancelThumbnail={cancelThumbnail}
                              className="relative bg-white rounded-lg overflow-hidden shadow-sm flex items-center justify-center min-h-[96px]"
                            >
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={`Page ${pNum}`}
                                  className="w-full h-auto object-contain"
                                />
                              ) : (
                                <span className="text-[11px] text-slate-400">...</span>
                              )}
                              {pageAnnsCount > 0 && (
                                <span className="absolute top-1 start-1 px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-extrabold shadow">
                                  {pageAnnsCount}
                                </span>
                              )}
                            </LazyThumbFrame>
                            <div className="mt-1 flex items-center justify-between px-1">
                              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                                {t.pageLabel} {pNum}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRotatePage(pNum, 90);
                                }}
                                className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 transition"
                                title={t.btnRotate}
                              >
                                <RotateCw className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {!isViewOnlyLocked && (
                      <div className="p-2 border-t border-slate-200 dark:border-slate-800">
                        <label className="w-full py-1.5 px-2.5 rounded-xl bg-slate-100 hover:bg-blue-50 dark:bg-slate-800 text-blue-600 dark:text-blue-400 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition">
                          <FilePlus2 className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'دمج ملف PDF' : 'Merge PDF'}</span>
                          <input
                            type="file"
                            accept="application/pdf"
                            multiple
                            onChange={(e) =>
                              e.target.files &&
                              e.target.files.length > 0 &&
                              handleMergeFiles(e.target.files)
                            }
                            className="hidden"
                          />
                        </label>
                      </div>
                    )}
                  </aside>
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
            <footer className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-2.5 py-1.5 flex items-center justify-between gap-2 z-30 shrink-0 overflow-x-auto no-scrollbar">
              {/* Left: Sidebar Toggle + Version & Attribution Pill */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowThumbnailsSidebar(!showThumbnailsSidebar)}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                    showThumbnailsSidebar
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <PanelRight className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t.menuPages}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsAboutModalOpen(true)}
                  className="hidden xl:flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap transition"
                >
                  <span>v{APP_VERSION}</span>
                  <span>•</span>
                  <span>{APP_AUTHOR}</span>
                </button>
              </div>

              {/* Center: First / Prev / Direct Page Input / Total / Next / Last + Interactive Page Slider */}
              <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-xl shrink-0">
                {/* First Page */}
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => jumpToPage(1)}
                  className="p-1 rounded-lg hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 transition"
                  title={t.firstPage}
                >
                  {lang === 'ar' ? (
                    <ChevronsRight className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronsLeft className="w-3.5 h-3.5" />
                  )}
                </button>

                {/* Previous Page */}
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => jumpToPage(currentPage - 1)}
                  className="p-1 rounded-lg hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 transition"
                  title={t.prevPage}
                >
                  {lang === 'ar' ? (
                    <ChevronRight className="w-4 h-4" />
                  ) : (
                    <ChevronLeft className="w-4 h-4" />
                  )}
                </button>

                {/* Direct Page Jump Input */}
                <div className="flex items-center gap-1 text-xs font-extrabold whitespace-nowrap">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={pageInputText}
                    onChange={(e) => setPageInputText(e.target.value.replace(/[^0-9]/g, ''))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const num = parseInt(pageInputText, 10);
                        if (!isNaN(num)) jumpToPage(num);
                      }
                    }}
                    onBlur={() => {
                      const num = parseInt(pageInputText, 10);
                      if (!isNaN(num)) jumpToPage(num);
                      else setPageInputText(String(currentPage));
                    }}
                    className="w-11 text-center py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-black focus:outline-none focus:ring-2 focus:ring-blue-500"
                    title={lang === 'ar' ? 'اكتب رقم الصفحة واضغط Enter' : 'Type page number & press Enter'}
                  />
                  <span className="text-slate-500">
                    {t.ofLabel} {totalPages}
                  </span>
                </div>

                {/* Next Page */}
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => jumpToPage(currentPage + 1)}
                  className="p-1 rounded-lg hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 transition"
                  title={t.nextPage}
                >
                  {lang === 'ar' ? (
                    <ChevronLeft className="w-4 h-4" />
                  ) : (
                    <ChevronRight className="w-4 h-4" />
                  )}
                </button>

                {/* Last Page */}
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => jumpToPage(totalPages)}
                  className="p-1 rounded-lg hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 transition"
                  title={t.lastPage}
                >
                  {lang === 'ar' ? (
                    <ChevronsLeft className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronsRight className="w-3.5 h-3.5" />
                  )}
                </button>

                {/* Quick Page Scrubber Slider (when document has > 2 pages) */}
                {totalPages > 2 && (
                  <input
                    type="range"
                    min={1}
                    max={totalPages}
                    value={currentPage}
                    onChange={(e) => jumpToPage(Number(e.target.value))}
                    className="hidden md:block w-24 lg:w-32 accent-blue-600 cursor-pointer ms-1"
                    title={`${t.pageLabel} ${currentPage} / ${totalPages}`}
                  />
                )}
              </div>

              {/* Right: Slideshow + Zoom Controls */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsPresentationOpen(true)}
                  className="p-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 transition"
                  title={t.startSlideshow}
                >
                  <Presentation className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsAutoFit(false);
                    setScale((s) => Math.max(0.35, +(s - 0.12).toFixed(2)));
                  }}
                  className="p-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 transition"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsAutoFit(true);
                    setScale(computeFitScaleForWidth(basePageWidth, pageViewMode));
                  }}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-extrabold whitespace-nowrap transition ${
                    isAutoFit
                      ? 'bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                  title={t.fitWidth}
                >
                  <span>{Math.round(scale * 100)}%</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsAutoFit(false);
                    setScale((s) => Math.min(2.6, +(s + 0.12).toFixed(2)));
                  }}
                  className="p-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 transition"
                  title="Zoom In"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
              </div>
            </footer>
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
