import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import type {
  DocSnapshot,
  OpenPdfDocumentTab,
  PageNumberSettings,
  PdfAnnotation,
  PdfDocumentMetadata,
  PdfFormField,
  RecentPdfFileMeta,
  WatermarkSettings,
} from '../types/pdf';
import {
  createBlankPdfDocumentBytes,
  createSamplePdfBytes,
  destroyPdfDocument,
  extractAllFormFields,
  loadPdfJsDocument,
  renderPageThumbnail,
} from '../services/pdfEngine';
import { extractEditablePdfState, mergeRestoredFormFields } from '../services/editablePdf';
import {
  getRecentFileBytes,
  removeRecentFileRecord,
  requestPersistentStorage,
  saveRecentFileRecord,
} from '../services/recentFilesDb';
import { makeRecentFileId } from '../services/fileFingerprint';
import { loadViewPrefs, removeViewPrefs, saveViewPrefs, type FileViewPrefs } from '../services/viewPrefs';
import { editSignature, hasUnsavedChanges } from '../services/dirtyState';
import { APP_AUTHOR, APP_WEBSITE_LABEL } from '../version';
import { getPlatform, type WritableFileHandle } from '../platform';
import { emptyHistory, type History } from '../state/history';
import { showToast, uiActions, useUiStore } from '../state/uiStore';
import { useThumbnails } from './useThumbnails';
import { useRecentFiles } from './useRecentFiles';
import { useViewport } from './useViewport';
import { useSearch } from './useSearch';

export const DEFAULT_WATERMARK: WatermarkSettings = {
  enabled: false,
  text: '',
  color: '#2563eb',
  opacity: 0.16,
  fontSize: 48,
  diagonal: true,
};

export const DEFAULT_PAGE_NUMBERS: PageNumberSettings = {
  enabled: false,
  position: 'bottom-center',
  format: 'arabic',
};

export interface OpenDocumentOptions {
  fullPath?: string;
  handle?: WritableFileHandle;
  initialPage?: number;
  restoredAnnotations?: PdfAnnotation[];
  restoredFormFields?: PdfFormField[];
  /** Key in "Recent files" when reopening one of its entries (keeps the same entry). */
  recentId?: string;
}

/**
 * The open documents: the tab list, the live state of the active one (bytes, PDF.js document, page,
 * annotations, fields, history, watermark, page numbers, metadata), and opening / switching / closing /
 * creating documents. Thumbnails, recent files, zoom and search hang off it because they all follow the
 * active document.
 */
export function useDocumentSession() {
  // Everything that depends on the environment (dialogs, saving, printing, files opened from outside).
  const platform = getPlatform();

  const lang = useUiStore((s) => s.lang);
  const pageViewMode = useUiStore((s) => s.pageViewMode);
  const showThumbnailsSidebar = useUiStore((s) => s.showThumbnailsSidebar);
  const activeTab = useUiStore((s) => s.activeTab);

  // Programmatic scroll signal for continuous mode
  const [scrollToPageSignal, setScrollToPageSignal] = useState<{
    page: number;
    seq: number;
  } | null>(null);
  const [pageInputText, setPageInputText] = useState<string>('1');

  // Multi-Document Tabs State
  const [openDocs, setOpenDocs] = useState<OpenPdfDocumentTab[]>([]);
  const [activeDocId, setActiveDocId] = useState<string>('');

  // Active Document Live State
  const [fileName, setFileName] = useState<string>('');
  const [desktopFilePath, setDesktopFilePath] = useState<string | undefined>(undefined);
  const [fileHandle, setFileHandle] = useState<WritableFileHandle | undefined>(undefined);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [activePassword, setActivePassword] = useState<string | undefined>(undefined);
  const [passwordPrompt, setPasswordPrompt] = useState<{
    fileName: string;
    incorrect: boolean;
    resolve: (password: string | null) => void;
  } | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const totalPagesRef = useRef<number>(1);
  const [useVectorFontEngine] = useState<boolean>(false);

  const promptForPassword = useCallback(
    (name: string, incorrect: boolean) =>
      new Promise<string | null>((resolve) => {
        setPasswordPrompt({ fileName: name, incorrect, resolve });
      }),
    []
  );

  const submitPasswordPrompt = useCallback((password: string) => {
    setPasswordPrompt((prev) => {
      prev?.resolve(password);
      return null;
    });
  }, []);

  const cancelPasswordPrompt = useCallback(() => {
    setPasswordPrompt((prev) => {
      prev?.resolve(null);
      return null;
    });
  }, []);
  const {
    thumbnails,
    pagesTextMap,
    populateThumbnailsAndText,
    requestThumbnail,
    cancelThumbnail,
    clearThumbnails,
  } = useThumbnails();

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
    keywords: 'PDF, Namat Studio, ستوديو نمط',
  });

  const newTabFileInputRef = useRef<HTMLInputElement | null>(null);

  // Sync pageInputText whenever currentPage changes
  useEffect(() => {
    setPageInputText(String(currentPage));
  }, [currentPage]);

  // Programmatic jump to a specific page (scrolls smoothly in continuous mode).
  // Reads totalPagesRef so calling jumpToPage right after reloadCurrentTabBytes (e.g. inserting a blank page)
  // clamps against the new page count rather than the pre-render closure value.
  const jumpToPage = useCallback((targetPage: number) => {
    const maxPages = Math.max(1, totalPagesRef.current);
    const clamped = Math.max(1, Math.min(maxPages, Math.round(targetPage)));
    setCurrentPage(clamped);
    setPageInputText(String(clamped));
    setScrollToPageSignal({ page: clamped, seq: Date.now() + Math.random() });
  }, []);

  const {
    searchQuery,
    searchMatches,
    activeMatchIndex,
    activeSearchMatch,
    searchFocusRequest,
    runSearch,
    selectMatch,
    nextMatch,
    prevMatch,
    resetSearch,
    requestSearchFocus,
  } = useSearch({ pagesTextMap, jumpToPage });

  const {
    mainViewportRef,
    scale,
    setScale,
    zoomMode,
    setZoomMode,
    isAutoFit,
    setBasePageWidth,
    setBasePageHeight,
    computeFitScale,
    zoomBy,
    fitWidth,
    fitPage,
  } = useViewport({ pdfDoc, currentPage, pageViewMode, showThumbnailsSidebar, activeTab });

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

  const {
    recentFiles,
    refreshRecentFiles,
    persistedRecentBytesRef,
    recentIdByTabRef,
    removeRecent,
    clearRecent,
  } = useRecentFiles({
    activeDocId,
    pdfBytes,
    fileName,
    desktopFilePath,
    totalPages,
    currentPage,
    firstThumbnail: thumbnails[0],
    annotations,
    formFields,
    isPasswordProtected: Boolean(activePassword),
  });

  // How the active file is shown (layout + zoom) is remembered per file, in the browser's local storage,
  // a moment after it changes. `pendingViewPrefsRef` holds the latest value so it can be written at once
  // before switching files or closing the page.
  const pendingViewPrefsRef = useRef<{ fileId: string; prefs: FileViewPrefs } | null>(null);
  const flushViewPrefs = useCallback(() => {
    const pending = pendingViewPrefsRef.current;
    if (pending) saveViewPrefs(pending.fileId, pending.prefs);
  }, []);

  useEffect(() => {
    const fileId = activeDocId ? recentIdByTabRef.current.get(activeDocId) : undefined;
    if (!fileId || !pdfDoc) {
      pendingViewPrefsRef.current = null;
      return;
    }
    pendingViewPrefsRef.current = { fileId, prefs: { viewMode: pageViewMode, zoomMode, scale } };
    const timer = window.setTimeout(flushViewPrefs, 400);
    return () => window.clearTimeout(timer);
  }, [activeDocId, pdfDoc, pageViewMode, zoomMode, scale, recentIdByTabRef, flushViewPrefs]);

  useEffect(() => {
    window.addEventListener('pagehide', flushViewPrefs);
    return () => window.removeEventListener('pagehide', flushViewPrefs);
  }, [flushViewPrefs]);

  /**
   * Shows a file the way it was last shown (page layout and zoom), or in the default way (fit width, the layout
   * in use) when it has no saved view. `pageWidthPt` / `pageHeightPt` are the size of its current page.
   */
  const applyFileView = useCallback(
    (fileId: string | undefined, pageWidthPt: number, pageHeightPt: number) => {
      const saved = fileId ? loadViewPrefs(fileId) : null;
      const layout = saved?.viewMode ?? pageViewMode;
      const mode = saved?.zoomMode ?? 'width';
      if (layout !== pageViewMode) uiActions.setPageViewMode(layout);
      setBasePageWidth(pageWidthPt);
      setBasePageHeight(pageHeightPt);
      setZoomMode(mode);
      setScale(
        saved && mode === 'custom' ? saved.scale : computeFitScale(pageWidthPt, pageHeightPt, mode, layout)
      );
    },
    [pageViewMode, setBasePageWidth, setBasePageHeight, setZoomMode, setScale, computeFitScale]
  );

  // Free the previous PDF.js document whenever it is replaced (page edit, tab switch) or closed.
  // Every page component has already aborted its render by the time this effect runs.
  const previousPdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  useEffect(() => {
    const previous = previousPdfDocRef.current;
    previousPdfDocRef.current = pdfDoc;
    if (previous && previous !== pdfDoc) void destroyPdfDocument(previous);
  }, [pdfDoc]);

  // Reload modified bytes inside the CURRENT active tab
  const reloadCurrentTabBytes = useCallback(
    async (bytes: Uint8Array, vectorFontMode = useVectorFontEngine): Promise<boolean> => {
      try {
        const doc = await loadPdfJsDocument(bytes, vectorFontMode, activePassword);
        const firstPage = await doc.getPage(Math.min(currentPage, doc.numPages));
        const vp = firstPage.getViewport({ scale: 1 });

        setPdfBytes(bytes);
        setPdfDoc(doc);
        totalPagesRef.current = doc.numPages;
        setTotalPages(doc.numPages);
        setCurrentPage((prev) => Math.min(Math.max(1, prev), doc.numPages));
        setBasePageWidth(vp.width);
        setBasePageHeight(vp.height);
        if (zoomMode !== 'custom') {
          setScale(computeFitScale(vp.width, vp.height, zoomMode, pageViewMode));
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
      activePassword,
      currentPage,
      zoomMode,
      setBasePageWidth,
      setBasePageHeight,
      setScale,
      populateThumbnailsAndText,
      useVectorFontEngine,
      computeFitScale,
      pageViewMode,
      lang,
    ]
  );

  // Create and activate a brand new Document Tab safely (and save to Recent Files)
  const openNewDocumentTab = useCallback(
    async (bytes: Uint8Array, name: string, options?: OpenDocumentOptions) => {
      flushViewPrefs(); // the file being left keeps the view it had
      try {
        // Open with PDF.js first so password-protected PDFs trigger the bilingual prompt (Phase 4.6)
        // and normal PDFs never download the lazy pdf-lib chunk.
        let password: string | undefined;
        let doc: pdfjsLib.PDFDocumentProxy | null = null;
        while (!doc) {
          try {
            doc = await loadPdfJsDocument(bytes, useVectorFontEngine, password);
          } catch (loadErr) {
            const errObj = loadErr as { name?: string; code?: number } | null;
            if (errObj?.name === 'PasswordException' || errObj?.code === 1 || errObj?.code === 2) {
              const entered = await promptForPassword(name, errObj.code === 2 || Boolean(password));
              if (entered === null) return;
              password = entered;
              continue;
            }
            throw loadErr;
          }
        }

        // Fast zero-cost marker check: only loads pdf-lib when the PDF carries embedded Namat edits.
        const extractedEditable = await extractEditablePdfState(bytes, password);
        const workingBytes = extractedEditable ? extractedEditable.basePdfBytes : bytes;
        const envelope = extractedEditable?.envelope ?? null;
        if (extractedEditable) {
          const cleanDoc = await loadPdfJsDocument(workingBytes, useVectorFontEngine, password);
          void destroyPdfDocument(doc);
          doc = cleanDoc;
        }
        const startPage = Math.max(1, Math.min(doc.numPages, options?.initialPage || 1));
        const firstPage = await doc.getPage(startPage);
        const vp = firstPage.getViewport({ scale: 1 });
        const pristineFields = await extractAllFormFields(doc);
        const extractedFields =
          options?.restoredFormFields && options.restoredFormFields.length > 0
            ? options.restoredFormFields
            : envelope
              ? mergeRestoredFormFields(pristineFields, envelope.formFields)
              : pristineFields;
        const initialAnns =
          options?.restoredAnnotations && options.restoredAnnotations.length > 0
            ? options.restoredAnnotations
            : (envelope?.annotations ?? []);
        const initialWatermark = envelope?.watermark ? { ...envelope.watermark } : { ...DEFAULT_WATERMARK };
        const initialPageNumbers = envelope?.pageNumbers
          ? { ...envelope.pageNumbers }
          : { ...DEFAULT_PAGE_NUMBERS };

        const newTabId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const cleanTitle = name.replace(/\.pdf$/i, '');
        const initialMeta: PdfDocumentMetadata = envelope?.metadata?.title
          ? { ...envelope.metadata }
          : {
              title: cleanTitle,
              author: `${APP_AUTHOR} (${APP_WEBSITE_LABEL})`,
              subject: 'PDF Document',
              keywords: 'PDF, Namat Studio, ستوديو نمط',
            };
        // "Clean" means: the file as it is on disk. Edits restored from inside the PDF itself are already
        // saved on disk, whereas edits restored only from browser Recent Files count as unsaved work.
        const savedSignature = editSignature({
          pdfBytes: workingBytes,
          annotations: envelope && !options?.restoredAnnotations?.length ? initialAnns : [],
          formFields: envelope && !options?.restoredFormFields?.length ? extractedFields : pristineFields,
          watermark: initialWatermark,
          pageNumbers: initialPageNumbers,
          metadata: initialMeta,
        });

        const newTab: OpenPdfDocumentTab = {
          id: newTabId,
          fileName: name,
          desktopFilePath: options?.fullPath,
          fileHandle: options?.handle,
          pdfBytes: workingBytes,
          currentPage: startPage,
          totalPages: doc.numPages,
          annotations: initialAnns,
          formFields: extractedFields,
          history: emptyHistory(),
          watermark: initialWatermark,
          pageNumbers: initialPageNumbers,
          metadata: initialMeta,
          savedSignature,
          password,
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
        setPdfBytes(workingBytes);
        setPdfDoc(doc);
        setActivePassword(password);
        totalPagesRef.current = doc.numPages;
        setTotalPages(doc.numPages);
        setCurrentPage(startPage);
        setPageInputText(String(startPage));
        applyFileView(recId, vp.width, vp.height);
        setAnnotations(initialAnns);
        setFormFields(extractedFields);
        setHistory(emptyHistory());
        setSelectedAnnotationId(null);
        setWatermark(initialWatermark);
        setPageNumbers(initialPageNumbers);
        setMetadata(initialMeta);
        resetSearch();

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

        // Render first page thumbnail for Recent Files DB only for unlocked documents:
        // never leak a visual thumbnail or plaintext edits of a password-protected PDF into IndexedDB.
        const firstThumb = password ? '' : await renderPageThumbnail(doc, 1, 180);
        await saveRecentFileRecord({
          id: recId,
          fileName: name,
          desktopFilePath: options?.fullPath,
          totalPages: doc.numPages,
          lastPage: startPage,
          lastOpenedAt: Date.now(),
          fileSize: bytes.byteLength,
          thumbnailDataUrl: firstThumb || undefined,
          pdfBytes: bytes,
          annotations: password ? [] : initialAnns,
          formFields: password ? [] : extractedFields,
        });
        persistedRecentBytesRef.current.set(recId, workingBytes);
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
      applyFileView,
      flushViewPrefs,
      lang,
      refreshRecentFiles,
      persistedRecentBytesRef,
      recentIdByTabRef,
      resetSearch,
      promptForPassword,
    ]
  );

  // Switch between open Document Tabs
  const handleSwitchDocumentTab = async (tabId: string) => {
    if (tabId === activeDocId) return;
    const target = openDocs.find((d) => d.id === tabId);
    if (!target) return;

    flushViewPrefs(); // the file being left keeps the view it had

    try {
      const doc = await loadPdfJsDocument(target.pdfBytes, useVectorFontEngine, target.password);
      const page = await doc.getPage(Math.min(target.currentPage, doc.numPages));
      const vp = page.getViewport({ scale: 1 });

      setActiveDocId(target.id);
      setFileName(target.fileName);
      setDesktopFilePath(target.desktopFilePath);
      setFileHandle(target.fileHandle);
      setPdfBytes(target.pdfBytes);
      setPdfDoc(doc);
      setActivePassword(target.password);
      totalPagesRef.current = doc.numPages;
      setTotalPages(doc.numPages);
      setCurrentPage(target.currentPage);
      setPageInputText(String(target.currentPage));
      applyFileView(recentIdByTabRef.current.get(target.id), vp.width, vp.height);
      setAnnotations(target.annotations);
      setFormFields(target.formFields || []);
      setHistory(target.history);
      setWatermark(target.watermark);
      setPageNumbers(target.pageNumbers);
      setMetadata(target.metadata);
      setSelectedAnnotationId(null);
      resetSearch();

      if (target.currentPage > 1) {
        setTimeout(() => {
          setScrollToPageSignal({ page: target.currentPage, seq: Date.now() });
        }, 100);
      }

      populateThumbnailsAndText(doc);
    } catch (err) {
      console.error('Error switching tab:', err);
    }
  };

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
      removeViewPrefs(rec.id);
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
      setOpenDocs((prev) =>
        prev.map((d) => (d.id === activeDocId ? { ...d, savedSignature: signature } : d))
      );
    },
    [activeDocId]
  );

  // Close an open Document Tab
  const handleCloseDocumentTab = async (e: MouseEvent | null, tabId: string) => {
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
      setActivePassword(undefined);
      setFileName('');
      setDesktopFilePath(undefined);
      setFileHandle(undefined);
      clearThumbnails();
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

  const handleCloseOtherTabs = async (keepTabId: string) => {
    const others = openDocs.filter((d) => d.id !== keepTabId);
    if (others.length === 0) return;
    const dirtyOthers = others.filter((d) => unsavedTabIds.has(d.id));
    if (dirtyOthers.length > 0) {
      const ok = await platform.confirm(
        lang === 'ar'
          ? `توجد تعديلات غير محفوظة في ${dirtyOthers.length} تبويب/تبويبات أخرى. هل تريد إغلاقها وفقدان التعديلات؟`
          : `${dirtyOthers.length} other tab(s) have unsaved changes. Close them and lose those changes?`
      );
      if (!ok) return;
    }
    for (const d of others) recentIdByTabRef.current.delete(d.id);
    const kept = openDocs.filter((d) => d.id === keepTabId);
    setOpenDocs(kept);
    if (activeDocId !== keepTabId && kept.length === 1) {
      await handleSwitchDocumentTab(kept[0].id);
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

  // Open PDF files with the native dialog when the platform has one (so "save" can write back to them),
  // otherwise with the standard <input type=file>.
  const handleTriggerOpenFilePicker = async () => {
    const opened = await platform.openFiles();
    if (opened === 'unsupported') {
      newTabFileInputRef.current?.click();
      return;
    }
    for (const file of opened) {
      await openNewDocumentTab(file.bytes, file.name, { fullPath: file.fullPath, handle: file.handle });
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
      showToast(lang === 'ar' ? 'الرجاء اختيار ملف بصيغة PDF' : 'Please select a valid PDF file');
    }
  };

  const handleCreateBlankPdf = async () => {
    const bytes = await createBlankPdfDocumentBytes();
    await openNewDocumentTab(bytes, lang === 'ar' ? 'مستند-جديد-فارغ.pdf' : 'New-Blank-Document.pdf');
    uiActions.setActiveTab('edit');
    showToast(lang === 'ar' ? 'تم إنشاء صفحة PDF بيضاء جديدة' : 'Created new blank PDF document');
  };

  const handleLoadSampleDocument = async () => {
    const bytes = await createSamplePdfBytes();
    await openNewDocumentTab(
      bytes,
      lang === 'ar' ? 'نموذج-استمارة-تفاعلية.pdf' : 'Sample-Interactive-Form.pdf'
    );
  };

  const cycleDocumentTab = (direction: 1 | -1) => {
    if (openDocs.length < 2) return;
    const index = openDocs.findIndex((d) => d.id === activeDocId);
    void handleSwitchDocumentTab(openDocs[(index + direction + openDocs.length) % openDocs.length].id);
  };

  return {
    // documents and tabs
    openDocs,
    activeDocId,
    unsavedTabIds,
    handleSwitchDocumentTab,
    handleCloseDocumentTab,
    handleCloseOtherTabs,
    cycleDocumentTab,
    markActiveTabSaved,
    // opening
    newTabFileInputRef,
    openNewDocumentTab,
    handleTriggerOpenFilePicker,
    handleOpenFilesIntoTabs,
    handleOpenRecentFile,
    handleCreateBlankPdf,
    handleLoadSampleDocument,
    reloadCurrentTabBytes,
    // live state of the active document
    fileName,
    setFileName,
    desktopFilePath,
    setDesktopFilePath,
    fileHandle,
    setFileHandle,
    pdfBytes,
    pdfDoc,
    activePassword,
    passwordPrompt,
    submitPasswordPrompt,
    cancelPasswordPrompt,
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
    // thumbnails and text index
    thumbnails,
    pagesTextMap,
    requestThumbnail,
    cancelThumbnail,
    // recent files
    recentFiles,
    removeRecent,
    clearRecent,
    // search
    searchQuery,
    searchMatches,
    activeMatchIndex,
    activeSearchMatch,
    searchFocusRequest,
    runSearch,
    selectMatch,
    nextMatch,
    prevMatch,
    requestSearchFocus,
    // zoom
    mainViewportRef,
    scale,
    zoomMode,
    isAutoFit,
    zoomBy,
    fitWidth,
    fitPage,
  };
}
export type DocumentSession = ReturnType<typeof useDocumentSession>;
