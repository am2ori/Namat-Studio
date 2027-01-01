import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type * as pdfjsLib from 'pdfjs-dist';
import type {
  DocEdits,
  DocSnapshot,
  KeptSnapshot,
  OpenPdfDocumentTab,
  PageNumberSettings,
  PdfAnnotation,
  PdfDocumentMetadata,
  PdfFormField,
  RecentPdfFileMeta,
  RecentPdfFileRecord,
  WatermarkSettings,
} from '../types/pdf';
import {
  destroyPdfDocument,
  extractAllFormFields,
  loadPdfJsDocument,
  passwordAsked,
  loadPdfWriter,
  renderPageThumbnail,
} from '../services/pdfEngine';
import { hasNamatEditsMarker, NAMAT_EDITS_FILENAME } from '../services/editsMarker';
import {
  getAllRecentFiles,
  getRecentFileBytes,
  removeRecentFileRecord,
  requestPersistentStorage,
  updateRecentFileMeta,
} from '../services/recentFilesDb';
import { fingerprintBytes, makeRecentFileId } from '../services/fileFingerprint';
import { opening } from '../services/opening';
import { foundFields, openedFiles } from '../services/countedWords';
import { loadViewPrefs, removeViewPrefs, saveViewPrefs, type FileViewPrefs } from '../services/viewPrefs';
import { editSignature, hasUnsavedChanges } from '../services/dirtyState';
import { detailsOf, withoutOldDefaults } from '../services/docDetails';
import { getPlatform, type OpenedFile, type WritableFileHandle } from '../platform';
import { emptyHistory, type History } from '../state/history';
import {
  outsideFormOf,
  parkHistory,
  parkUnless,
  provePark,
  readContent,
  versionOf,
  type PdfContent,
} from '../services/pdfContent';
import { adoptCopy, isNativeContent, releaseIfNeverUsed, releaseUnused } from '../services/nativeCopy';
import { showToast, uiActions, useUiStore } from '../state/uiStore';
import { useThumbnails } from './useThumbnails';
import { useRecentFiles, looseId } from './useRecentFiles';
import { useViewport } from './useViewport';
import { placeIn, settlePlace, type Place } from '../services/placeIn';
import { useSearch } from './useSearch';
import { useLatest } from './useLatest';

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

/** Up to here the text of a phone's document is read as soon as it is open. */
const TEXT_AT_ONCE = 20 * 1024 * 1024;
const textLater = (content: PdfContent) =>
  __MOBILE__ && isNativeContent(content) && content.byteLength > TEXT_AT_ONCE;

export interface OpenDocumentOptions {
  fullPath?: string;
  handle?: WritableFileHandle;
  /** The file at `fullPath` can be opened again later, and `bytes` are what it holds. */
  lasting?: boolean;
  initialPage?: number;
  /** Edits kept in "Recent files", put back on top of the file. */
  restored?: Partial<Omit<DocEdits, 'pdfBytes'>>;
  /** False when `restored` is what the user last saved. Left out by entries of older versions, which did not know. */
  restoredIsUnsaved?: boolean;
  /** A save from here of what is being opened has just been found to have arrived. */
  savedHere?: boolean;
  /** Key in "Recent files" when reopening one of its entries (keeps the same entry). */
  recentId?: string;
  /** Where the entry says the file is, when it is not there any more. */
  recentPath?: string;
  diskFingerprint?: string;
}

/** The edits of a "Recent files" entry. Entries of older versions stay silent about what they do not know. */
function restoredEdits(rec: RecentPdfFileMeta): OpenDocumentOptions['restored'] {
  const isComplete = rec.hasUnsavedEdits !== undefined;
  const { annotations, formFields, watermark, pageNumbers, metadata } = rec;
  return {
    ...(annotations && (isComplete || annotations.length > 0) ? { annotations } : {}),
    ...(formFields && (isComplete || formFields.length > 0) ? { formFields } : {}),
    ...(watermark ? { watermark } : {}),
    ...(pageNumbers ? { pageNumbers } : {}),
    ...(metadata ? { metadata } : {}),
  };
}

async function isSameFile(tab: OpenPdfDocumentTab, options: OpenDocumentOptions): Promise<boolean> {
  if (options.fullPath) return tab.desktopFilePath === options.fullPath;
  const compare = (tab.fileHandle as { isSameEntry?: (other: unknown) => Promise<boolean> } | undefined)
    ?.isSameEntry;
  if (!options.handle || !compare) return false;
  try {
    return await compare.call(tab.fileHandle, options.handle);
  } catch {
    return false;
  }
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

  // Opening, switching, closing and page operations load documents, which takes time. They run one after the other, so
  // two quick clicks never work on the same old state or finish in the wrong order.
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const enqueue = useCallback(<T>(job: () => Promise<T>): Promise<T> => {
    const run = queueRef.current.then(job);
    queueRef.current = run.catch(() => {});
    return run;
  }, []);

  const lang = useUiStore((s) => s.lang);
  const pageViewMode = useUiStore((s) => s.pageViewMode);
  const showThumbnailsSidebar = useUiStore((s) => s.showThumbnailsSidebar);
  const activeTab = useUiStore((s) => s.activeTab);

  // Programmatic scroll signal for continuous mode
  const [scrollToPageSignal, setScrollToPageSignal] = useState<{
    page: number;
    seq: number;
    left?: Place;
  } | null>(null);
  const [pageInputText, setPageInputText] = useState<string>('1');

  // Multi-Document Tabs State
  const [openDocs, showOpenDocs] = useState<OpenPdfDocumentTab[]>([]);
  const [activeDocId, showActiveDocId] = useState<string>('');
  // The same two, readable at once by queued work that runs before the next render.
  const openDocsRef = useRef<OpenPdfDocumentTab[]>([]);
  const activeDocIdRef = useRef<string>('');
  const setOpenDocs = useCallback((change: (docs: OpenPdfDocumentTab[]) => OpenPdfDocumentTab[]) => {
    openDocsRef.current = change(openDocsRef.current);
    showOpenDocs(openDocsRef.current);
  }, []);
  const setActiveDocId = useCallback((id: string) => {
    activeDocIdRef.current = id;
    showActiveDocId(id);
  }, []);

  // Active Document Live State
  const [fileName, setFileName] = useState<string>('');
  const [desktopFilePath, setDesktopFilePath] = useState<string | undefined>(undefined);
  const [fileHandle, setFileHandle] = useState<WritableFileHandle | undefined>(undefined);
  const [pdfBytes, setPdfBytes] = useState<PdfContent | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [activePassword, setActivePassword] = useState<string | undefined>(undefined);
  const [passwordPrompt, setPasswordPrompt] = useState<{
    fileName: string;
    incorrect: boolean;
    /** The file is to be added to the open one, not opened. */
    joins: boolean;
    resolve: (password: string | null) => void;
  } | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const totalPagesRef = useRef<number>(1);
  const [useVectorFontEngine] = useState<boolean>(false);

  const promptForPassword = useCallback(
    (name: string, incorrect: boolean, joins = false) =>
      new Promise<string | null>((resolve) => {
        setPasswordPrompt((before) => {
          before?.resolve(null); // one question at a time: the one before counts as not answered
          return { fileName: name, incorrect, joins, resolve };
        });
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
    readTextNow,
  } = useThumbnails();

  // Native Interactive Form Fields (AcroForm) + Custom Annotations + Undo/Redo History
  const [formFields, setFormFields] = useState<PdfFormField[]>([]);
  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [history, setHistory] = useState<History<KeptSnapshot>>(() => emptyHistory());
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);

  // Document-level enhancements for active document
  const [watermark, setWatermark] = useState<WatermarkSettings>(DEFAULT_WATERMARK);
  const [pageNumbers, setPageNumbers] = useState<PageNumberSettings>(DEFAULT_PAGE_NUMBERS);
  const [metadata, setMetadata] = useState<PdfDocumentMetadata>({
    title: '',
    author: '',
    subject: '',
    keywords: '',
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
    zoomAbout,
    pageWidths,
    fitWidth,
    fitPage,
  } = useViewport({ pdfDoc, currentPage, pageViewMode, showThumbnailsSidebar, activeTab });

  const latestView = useLatest({
    activePassword,
    currentPage,
    zoomMode,
    pageViewMode,
    lang,
    annotations,
    formFields,
  });

  // Only the version on the screen stays in the page's memory: what undo and "as saved" hold of others is parked.
  const savedBytes = openDocs.find((doc) => doc.id === activeDocId)?.savedState.pdfBytes;
  useEffect(() => {
    if (!pdfBytes) return;
    const onScreen = versionOf(pdfBytes);
    const others = [...history.past, ...history.future, ...(savedBytes ? [{ pdfBytes: savedBytes }] : [])]
      .map((state) => state.pdfBytes)
      .filter((content) => content instanceof Uint8Array && versionOf(content) !== onScreen);
    if (others.length === 0) return;
    void Promise.all(others.map(provePark)).then(() => {
      setHistory((h) => parkHistory(h, onScreen));
      setOpenDocs((prev) => {
        let changed = false;
        const next = prev.map((doc) => {
          if (doc.id !== activeDocId) return doc;
          const savedState = parkUnless(doc.savedState, onScreen);
          changed = savedState !== doc.savedState;
          return changed ? { ...doc, savedState } : doc;
        });
        return changed ? next : prev;
      });
    });
  }, [pdfBytes, history, savedBytes, activeDocId, setOpenDocs]);

  // Phones: a native copy is let go of when no tab, undo step or "as saved" stands on it, after what is still to be
  // written has been written.
  const inUseRef = useRef<Set<object>>(new Set());
  const writeInTurnRef = useRef<((job: () => Promise<void>) => Promise<void>) | null>(null);
  useEffect(() => {
    if (!__MOBILE__) return;
    const states = [history, ...openDocs.map((doc) => doc.history)].flatMap((h) => [...h.past, ...h.future]);
    const contents = [
      ...(pdfBytes ? [pdfBytes] : []),
      ...[...states, ...openDocs, ...openDocs.map((doc) => doc.savedState)].map((state) => state.pdfBytes),
    ].map(outsideFormOf);
    inUseRef.current = new Set(contents);
    contents.forEach((content) => isNativeContent(content) && adoptCopy(content));
    // Neither what stands on a copy now nor what does when it is this job's turn: a document that is closed meanwhile is
    // still to be written, and one that is opened meanwhile is new.
    const now = inUseRef.current;
    void writeInTurnRef.current?.(async () => releaseUnused(new Set([...now, ...inUseRef.current])));
  }, [pdfBytes, history, openDocs]);

  // The active document among the open ones is what is on the screen, from the moment it is there: a save reads it
  // here, and one that is pressed at once must not leave out the newest mark. Those who draw the list get it a moment
  // later, so that the change itself is not held up.
  const shown = useMemo(
    () => ({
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
    }),
    [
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
    ]
  );
  useLayoutEffect(() => {
    const { pdfBytes: bytes } = shown;
    if (!activeDocId || !bytes) return;
    openDocsRef.current = openDocsRef.current.map((doc) =>
      doc.id === activeDocId ? { ...doc, ...shown, pdfBytes: bytes } : doc
    );
  }, [activeDocId, shown]);
  useEffect(() => showOpenDocs(openDocsRef.current), [activeDocId, shown]);

  const {
    recentFiles,
    refreshRecentFiles,
    writeInTurn,
    addEntry,
    contentOf,
    moveEntry,
    rememberTab,
    separateEntry,
    followToNewFile,
    pauseUpdates,
    recentIdByTabRef,
    removeRecent,
    clearRecent,
  } = useRecentFiles(
    openDocs.find((d) => d.id === activeDocId),
    thumbnails[0]
  );

  writeInTurnRef.current = writeInTurn;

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

  /** Where each open document was read when it was left: the lines at the upper edge, not only the page. */
  const placesRef = useRef(new Map<string, Place>());
  const leavePlace = () => {
    const view = mainViewportRef.current;
    const id = activeDocIdRef.current;
    if (!view || !id) return;
    settlePlace(view);
    const sheets = [...view.querySelectorAll<HTMLElement>('[data-page-number]')];
    const found = placeIn(
      view,
      sheets.map((el) => [Number(el.dataset.pageNumber), el])
    );
    if (found) placesRef.current.set(id, found);
    else placesRef.current.delete(id);
  };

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

  /**
   * Shows other PDF bytes in the active tab (a page operation, or undoing one) together with the edits that belong to
   * them, all at once. Nothing changes and the answer is false when the bytes cannot be loaded.
   */
  const replaceActiveDocument = useCallback(
    async (
      bytes: PdfContent,
      remap: (
        edits: Pick<DocSnapshot, 'annotations' | 'formFields'>
      ) => Pick<DocSnapshot, 'annotations' | 'formFields'>
    ): Promise<boolean> => {
      const { activePassword, currentPage, zoomMode, pageViewMode, lang } = latestView.current;
      try {
        const doc = await loadPdfJsDocument(bytes, useVectorFontEngine, activePassword);
        const shownPage = await doc.getPage(Math.min(currentPage, doc.numPages));
        const vp = shownPage.getViewport({ scale: 1 });
        const edits = remap(latestView.current);

        // Work that waits in the queue starts from what is set here, so it has to be on the screen before we return.
        flushSync(() => {
          setPdfBytes(bytes);
          setPdfDoc(doc);
          totalPagesRef.current = doc.numPages;
          setTotalPages(doc.numPages);
          setCurrentPage((prev) => Math.min(Math.max(1, prev), doc.numPages));
          setAnnotations(edits.annotations);
          setFormFields(edits.formFields);
          setBasePageWidth(vp.width);
          setBasePageHeight(vp.height);
          if (zoomMode !== 'custom') {
            setScale(computeFitScale(vp.width, vp.height, zoomMode, pageViewMode));
          }
        });

        void populateThumbnailsAndText(doc, textLater(bytes));
        return true;
      } catch (err) {
        console.error('Failed to reload PDF bytes:', err);
        showToast(lang === 'ar' ? 'تعذر تحديث صفحات الملف' : 'Failed to reload PDF pages', 'problem');
        return false;
      }
    },
    [
      latestView,
      setBasePageWidth,
      setBasePageHeight,
      setScale,
      populateThumbnailsAndText,
      useVectorFontEngine,
      computeFitScale,
    ]
  );

  /** Puts a tab on the screen: the live state above becomes the state of this tab. */
  const showTab = (
    tab: OpenPdfDocumentTab,
    doc: pdfjsLib.PDFDocumentProxy,
    pageSize: { width: number; height: number }
  ) => {
    setActiveDocId(tab.id);
    setFileName(tab.fileName);
    setDesktopFilePath(tab.desktopFilePath);
    setFileHandle(tab.fileHandle);
    setPdfBytes(tab.pdfBytes);
    setPdfDoc(doc);
    setActivePassword(tab.password);
    totalPagesRef.current = doc.numPages;
    setTotalPages(doc.numPages);
    setCurrentPage(tab.currentPage);
    setPageInputText(String(tab.currentPage));
    applyFileView(recentIdByTabRef.current.get(tab.id), pageSize.width, pageSize.height);
    setAnnotations(tab.annotations);
    setFormFields(tab.formFields);
    setHistory(tab.history);
    setSelectedAnnotationId(null);
    setWatermark(tab.watermark);
    setPageNumbers(tab.pageNumbers);
    setMetadata(tab.metadata);
    resetSearch();

    // Also for the first page: the reading area is still scrolled to where the document before was read.
    const left = placesRef.current.get(tab.id);
    setScrollToPageSignal({ page: tab.currentPage, seq: Date.now() + Math.random(), left });
  };

  const showNothing = () => {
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
    resetSearch();
  };

  /** The file of a tab holds something else now. The tab becomes a copy without a place, with an entry of its own. */
  const letGoOfFile = useCallback(
    (tab: OpenPdfDocumentTab) => {
      const recentId = recentIdByTabRef.current.get(tab.id);
      if (recentId) recentIdByTabRef.current.set(tab.id, separateEntry(recentId));
      setOpenDocs((prev) =>
        prev.map((d) =>
          d.id === tab.id ? { ...d, desktopFilePath: undefined, diskFingerprint: undefined } : d
        )
      );
      if (tab.id === activeDocIdRef.current) setDesktopFilePath(undefined);
    },
    [recentIdByTabRef, separateEntry, setOpenDocs]
  );

  // Create and activate a brand new Document Tab safely (and save to Recent Files)
  const openTab = async (bytes: PdfContent, name: string, options: OpenDocumentOptions = {}) => {
    flushViewPrefs(); // the file being left keeps the view it had
    leavePlace();
    try {
      // Open with PDF.js first so password-protected PDFs trigger the bilingual prompt (Phase 4.6)
      // and normal PDFs never download the lazy pdf-lib chunk.
      let password: string | undefined;
      let doc: pdfjsLib.PDFDocumentProxy | null = null;
      while (!doc) {
        try {
          doc = await loadPdfJsDocument(bytes, useVectorFontEngine, password);
        } catch (loadErr) {
          const asked = passwordAsked(loadErr);
          if (asked) {
            const entered = await promptForPassword(name, asked.wrong || Boolean(password));
            if (entered === null) return;
            password = entered;
            continue;
          }
          throw loadErr;
        }
      }

      // Fast zero-cost marker check: only loads pdf-lib when the PDF carries embedded Namat edits. On a native copy
      // PDF.js is asked, which reads only what it needs; edits of ours can only be taken out of the whole file.
      const marked =
        __MOBILE__ && isNativeContent(bytes)
          ? Object.keys((await doc.getAttachments()) ?? {}).includes(NAMAT_EDITS_FILENAME)
          : hasNamatEditsMarker(bytes as Uint8Array);
      const editable = marked ? await import('../services/editablePdf') : null;
      const said = await doc.getMetadata().catch(() => null);
      const info = (said?.info ?? {}) as Record<string, unknown>;
      const details = withoutOldDefaults(detailsOf(info, String(said?.metadata?.getRaw() ?? '')));
      // Kept for "Recent files": a locked file's copy is released when the tab stands on what was taken out of it.
      const whole = marked ? await readContent(bytes) : null;
      const extractedEditable =
        editable && whole && (await editable.extractEditablePdfState(whole, password));
      const workingBytes = extractedEditable ? extractedEditable.basePdfBytes : bytes;
      const envelope = extractedEditable?.envelope ?? null;
      if (extractedEditable) {
        const cleanDoc = await loadPdfJsDocument(workingBytes, useVectorFontEngine, password);
        void destroyPdfDocument(doc);
        doc = cleanDoc;
      }
      const startPage = Math.max(1, Math.min(doc.numPages, options.initialPage || 1));
      const firstPage = await doc.getPage(startPage);
      const vp = firstPage.getViewport({ scale: 1 });
      const pristineFields = await extractAllFormFields(doc);

      // What the file itself holds: edits that this app saved inside the PDF, or none.
      const inFile: DocEdits = {
        pdfBytes: workingBytes,
        annotations: envelope?.annotations ?? [],
        formFields:
          editable && envelope
            ? editable.mergeRestoredFormFields(
                pristineFields,
                envelope.formFields,
                extractedEditable?.changedSince
              )
            : pristineFields,
        watermark: { ...(envelope?.watermark ?? DEFAULT_WATERMARK) },
        pageNumbers: { ...(envelope?.pageNumbers ?? DEFAULT_PAGE_NUMBERS) },
        metadata: details,
      };
      const edits: DocEdits = { ...inFile, ...options.restored };
      edits.metadata = withoutOldDefaults(edits.metadata, details, name.replace(/\.pdf$/i, ''));
      // Pictures in documents that were saved before pictures were cleaned (see services/cleanPicture).
      if ([...inFile.annotations, ...edits.annotations].some((a) => a.imageDataUrl)) {
        const { cleanMarkPictures } = await import('../services/cleanPicture');
        const clean = await cleanMarkPictures(inFile.annotations);
        inFile.annotations = clean.marks;
        const restored = await cleanMarkPictures(edits.annotations);
        edits.annotations = restored.marks;
        if (clean.failed + restored.failed > 0) {
          showToast(
            lang === 'ar'
              ? 'تعذر تنظيف صورة في هذا الملف: قد يبقى فيها مكان التقاطها وتاريخه'
              : 'A picture in this file could not be cleaned: it may still say where and when it was taken',
            'problem'
          );
        }
      }
      const savedState = options.restored && options.restoredIsUnsaved === false ? edits : inFile;

      const recId =
        options.recentId ||
        (await makeRecentFileId({ desktopFilePath: options.fullPath, fileName: name, bytes }));
      // A file this app saved before has its signature broken already, if it had one.
      const signed = !marked && Boolean(info.IsSignaturesPresent);
      const newTab: OpenPdfDocumentTab = {
        signed,
        ...edits,
        id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        fileName: name,
        desktopFilePath: options.fullPath,
        fileHandle: options.handle,
        currentPage: startPage,
        totalPages: doc.numPages,
        history: emptyHistory(),
        savedState,
        // Edits that were never saved stay unsaved, also those that changed the pages themselves (their bytes are
        // already part of `workingBytes`): no state is equal to an empty signature.
        savedSignature: options.restoredIsUnsaved ? '' : editSignature(savedState),
        diskFingerprint: options.diskFingerprint,
        savedHere: options.savedHere,
        password,
        permissions: password ? await doc.getPermissions() : undefined,
        contentInFile: options.lasting && options.fullPath ? versionOf(workingBytes) : undefined,
      };
      recentIdByTabRef.current.set(newTab.id, recId);
      if (__MOBILE__ && isNativeContent(workingBytes)) adoptCopy(workingBytes);
      const openedDoc = doc;
      flushSync(() => {
        setOpenDocs((prev) => [...prev, newTab]);
        showTab(newTab, openedDoc, vp);
        uiActions.setIsHomeShown(false);
      });

      if (edits.formFields.length > 0) {
        showToast(foundFields(edits.formFields.length, lang));
      }

      // One message shows at a time: what matters more comes last.
      if (extractedEditable?.pagesChanged) {
        showToast(
          lang === 'ar'
            ? 'غيّر برنامج آخر صفحات هذا الملف. العلامات والإجابات التي أُضيفت من قبل تُرى، ولم يعد تعديلها ممكناً'
            : 'Another program changed the pages. The marks and answers made before can be seen but no longer changed',
          'problem'
        );
      }
      if (extractedEditable?.othersKept) {
        showToast(
          lang === 'ar'
            ? 'في هذا الملف صفحات من ملف آخر. العلامات التي جاءت معها تُرى ولا يمكن تعديلها'
            : 'Some pages came from another file. The marks on them can be seen but not changed',
          'problem'
        );
      }
      // Said before anything is changed: a saved copy of a signed file no longer carries a signature that holds.
      if (signed) {
        showToast(
          lang === 'ar'
            ? 'هذا الملف موقّع بشهادة رقمية. حفظ أي تعديل عليه يبطل التوقيع'
            : 'This file is signed with a certificate. Saving any change to it breaks the signature',
          'problem'
        );
      }

      // The entry in "Recent files" is written in the background: the document is already on the screen.
      void (async () => {
        // The entry keeps its own copy unless the file itself can be opened again.
        const kept = newTab.contentInFile
          ? undefined
          : password
            ? (whole ?? (await readContent(bytes)))
            : await readContent(workingBytes);
        const record: RecentPdfFileRecord = {
          id: recId,
          fileName: name,
          desktopFilePath: options.fullPath ?? options.recentPath,
          totalPages: openedDoc.numPages,
          lastPage: startPage,
          lastOpenedAt: Date.now(),
          fileSize: bytes.byteLength,
          pdfBytes: kept,
          annotations: password ? [] : edits.annotations,
          formFields: password ? [] : edits.formFields,
          ...(password
            ? {}
            : {
                watermark: edits.watermark,
                pageNumbers: edits.pageNumbers,
                metadata: edits.metadata,
                hasUnsavedEdits: hasUnsavedChanges(newTab),
              }),
          diskFingerprint: options.diskFingerprint,
        };
        await addEntry(record, workingBytes);
        // Never keep a picture (or edits, see above) of a document that asks for a password.
        const thumbnailDataUrl = password ? '' : await renderPageThumbnail(openedDoc, 1, 180).catch(() => '');
        const idNow = recentIdByTabRef.current.get(newTab.id) ?? recId;
        if (thumbnailDataUrl) await writeInTurn(() => updateRecentFileMeta(idNow, { thumbnailDataUrl }));
        void refreshRecentFiles();
        void requestPersistentStorage(); // ask the browser to keep these files (once per page load)
      })().catch((err: unknown) => console.warn('Could not keep the file in recent files:', err));

      void populateThumbnailsAndText(doc, textLater(workingBytes));
    } catch (err) {
      console.error('Error opening PDF tab:', err);
      showToast(
        lang === 'ar'
          ? `تعذر فتح الملف "${name}"، تأكد أنه ملف PDF سليم`
          : `Could not open "${name}", please verify it is a valid PDF`,
        'problem'
      );
    }
  };

  // Switch between open Document Tabs
  const switchTab = async (tabId: string): Promise<boolean> => {
    if (tabId === activeDocIdRef.current) return true;
    const target = openDocsRef.current.find((d) => d.id === tabId);
    if (!target) return false;

    flushViewPrefs(); // the file being left keeps the view it had
    leavePlace();

    try {
      const doc = await loadPdfJsDocument(target.pdfBytes, useVectorFontEngine, target.password);
      const page = await doc.getPage(Math.min(target.currentPage, doc.numPages));
      const vp = page.getViewport({ scale: 1 });
      flushSync(() => showTab(target, doc, vp));
      void populateThumbnailsAndText(doc, textLater(target.pdfBytes));
      return true;
    } catch (err) {
      console.error('Error switching tab:', err);
      showToast(
        lang === 'ar' ? `تعذر عرض الملف "${target.fileName}"` : `Could not show "${target.fileName}"`,
        'problem'
      );
      return false;
    }
  };

  /** Opens a file from its place (disk or browser file handle), or shows the tab that already has it. */
  const openFile = async (file: OpenedFile, options: OpenDocumentOptions = {}) => {
    try {
      await openFromPlace(file, options);
    } finally {
      // A phone's copy that became no document goes at once.
      if (__MOBILE__ && isNativeContent(file.bytes)) releaseIfNeverUsed(file.bytes);
      if (__MOBILE__) opening.done(file);
    }
  };

  const openFromPlace = async (file: OpenedFile, options: OpenDocumentOptions) => {
    const source = { fullPath: file.fullPath, handle: file.handle, lasting: file.lasting };
    const fingerprint = file.fullPath ? await fingerprintBytes(file.bytes) : undefined;

    for (const tab of openDocsRef.current) {
      if (!(await isSameFile(tab, source))) continue;
      const changedOutside = Boolean(
        fingerprint &&
        tab.diskFingerprint &&
        tab.diskFingerprint !== fingerprint &&
        tab.unconfirmedSave?.fingerprint !== fingerprint
      );
      if (changedOutside && !hasUnsavedChanges(tab)) {
        // Another program wrote the file meanwhile, and nothing here would be lost: show the new content.
        recentIdByTabRef.current.delete(tab.id);
        placesRef.current.delete(tab.id);
        await openTab(file.bytes, file.name, {
          ...source,
          initialPage: tab.currentPage,
          diskFingerprint: fingerprint,
        });
        await removeTabs([tab.id]);
        return;
      }
      if (await switchTab(tab.id)) uiActions.setIsHomeShown(false);
      if (changedOutside) {
        showToast(
          lang === 'ar'
            ? 'الملف تغيّر من برنامج آخر. المعروض هنا نسختك وفيها تعديلات لم تُحفظ'
            : 'Another program changed this file. You are seeing your copy, with changes that are not saved',
          'problem'
        );
      }
      return;
    }

    // A copy that is open since the file was missing: the file is back, and takes its own entry.
    for (const tab of openDocsRef.current) {
      if (file.fullPath && recentIdByTabRef.current.get(tab.id) === file.fullPath) letGoOfFile(tab);
    }

    // Entries of older versions can have the key of the file that this one was once saved from.
    const ownEntry = async (id: string | undefined): Promise<string | undefined> => {
      const path = file.fullPath;
      if (path && id && id !== path) await moveEntry(id, path);
      return path ?? id;
    };

    // The app ended last time before the edits in this file were saved: they are still in "Recent files".
    await writeInTurn(async () => {}); // what is being written there comes first
    let kept = file.fullPath
      ? (await getAllRecentFiles()).find(
          (rec) => rec.desktopFilePath === file.fullPath && rec.hasUnsavedEdits
        )
      : undefined;
    let stored: Uint8Array | undefined;
    if (kept) {
      const entry = kept;
      // Where the file is what the edits were made on, a copy is not needed; else the draft may hold one.
      const isTheFile = file.lasting && entry.diskFingerprint === fingerprint && !entry.contentInDraft;
      try {
        stored = isTheFile
          ? await getRecentFileBytes(entry.id).catch(() => contentOf(entry))
          : await contentOf(entry);
        if (!stored && entry.contentInDraft) throw new Error('The draft with the changed pages is gone');
      } catch (err) {
        console.warn('Could not read the kept content:', err);
        // The entry stays as it is. This opening gets a key of its own, so that nothing lands on top of it.
        await openTab(file.bytes, file.name, {
          ...options,
          ...source,
          recentId: looseId(),
          diskFingerprint: fingerprint,
        });
        showToast(
          lang === 'ar'
            ? 'تعذرت قراءة تعديلاتك التي لم تُحفظ. بقيت في القائمة كما هي، والمعروض هو الملف كما هو الآن'
            : 'Your unsaved changes could not be read. They stay in the list; this is the file as it is now',
          'problem'
        );
        return;
      }
    }
    // A save that was not confirmed before the app closed, and that is in the file now, was ours.
    const arrived = __MOBILE__ && Boolean(fingerprint) && kept?.unconfirmedSave?.fingerprint === fingerprint;
    const confirmed = arrived && Boolean(kept?.unconfirmedSave?.untouched);
    if (confirmed) kept = undefined;
    // An entry without a copy of its own has its edits for the file itself.
    const keptBytes: PdfContent | undefined = stored ?? (file.lasting ? file.bytes : undefined);
    if (kept && keptBytes) {
      const sameFile = kept.diskFingerprint === fingerprint || arrived;
      await openTab(keptBytes, kept.fileName, {
        // Changed by another program since then: the edits must not be written over the newer file, so they become a
        // copy without a place.
        ...(sameFile ? { ...source, lasting: !stored && source.lasting } : {}),
        initialPage: kept.lastPage,
        restored: restoredEdits(kept),
        restoredIsUnsaved: true,
        recentId: sameFile ? await ownEntry(kept.id) : separateEntry(kept.id),
        diskFingerprint: sameFile ? fingerprint : undefined,
      });
      if (!sameFile && !stored) {
        showToast(
          lang === 'ar'
            ? 'الملف تغيّر من برنامج آخر. وضعنا تعديلاتك التي لم تُحفظ على محتواه الجديد في نسخة منفصلة، فتأكد من مواضعها'
            : 'Another program changed this file. Your unsaved changes are on its new content, in a separate copy: check where they are',
          'problem'
        );
        return;
      }
      showToast(
        sameFile
          ? lang === 'ar'
            ? 'استرجعنا تعديلات لم تُحفظ في المرة السابقة. احفظها أو أغلق الملف بدون حفظ'
            : 'Your changes from last time were not saved, so we brought them back. Save them, or close without saving'
          : lang === 'ar'
            ? 'استرجعنا تعديلاتك التي لم تُحفظ في نسخة منفصلة، لأن الملف تغيّر بعدها من برنامج آخر. افتح الملف مرة أخرى لترى ما فيه الآن'
            : 'Your unsaved changes are back in a separate copy, because another program changed the file since. Open the file again to see what it holds now'
      );
      return;
    }

    await openTab(file.bytes, file.name, {
      ...options,
      ...source,
      recentId: await ownEntry(options.recentId),
      diskFingerprint: fingerprint,
      savedHere: confirmed,
    });
    if (__MOBILE__ && confirmed) showToast(lang === 'ar' ? 'تأكد الحفظ' : 'The save is confirmed');
  };

  // Reopen a file from Recent Files list
  const openRecent = async (rec: RecentPdfFileMeta) => {
    const done = __MOBILE__ ? opening.hold(rec.fileName) : undefined;
    try {
      await reopen(rec);
    } finally {
      done?.();
    }
  };

  const reopen = async (rec: RecentPdfFileMeta) => {
    const existingTab = openDocsRef.current.find((d) =>
      d.desktopFilePath && rec.desktopFilePath
        ? d.desktopFilePath === rec.desktopFilePath
        : recentIdByTabRef.current.get(d.id) === rec.id
    );
    if (existingTab) {
      if (await switchTab(existingTab.id)) uiActions.setIsHomeShown(false);
      return;
    }

    // The desktop app opens the file itself, so it shows what is on disk now and "save" writes back to it.
    let movedAway = false;
    if (rec.desktopFilePath && platform.files) {
      const file = await platform.files.reopenFile(rec.desktopFilePath).catch(() => 'missing' as const);
      if (typeof file === 'object') {
        await openFile(file, { initialPage: rec.lastPage, recentId: rec.id });
        return;
      }
      movedAway = file === 'missing';
    }

    let storedBytes: Uint8Array | undefined;
    try {
      storedBytes = await contentOf(rec);
    } catch (err) {
      console.warn('Could not read the kept content:', err);
      showToast(
        lang === 'ar'
          ? `تعذرت قراءة النسخة المحفوظة من «${rec.fileName}» الآن، وبقيت في القائمة كما هي`
          : `The kept copy of "${rec.fileName}" cannot be read just now. It stays in the list`,
        'problem'
      );
      return;
    }
    // A phone keeps no copy of a file it can reach by its reference. That it cannot just now says little: cloud storage
    // may be offline. The entry stays.
    if (!storedBytes && __MOBILE__ && rec.desktopFilePath) {
      showToast(
        lang === 'ar'
          ? `تعذر الوصول إلى «${rec.fileName}» الآن. ربما نُقل أو حُذف، أو أن التخزين السحابي غير متصل`
          : `"${rec.fileName}" cannot be reached now. It was moved or deleted, or its cloud storage is offline`,
        'problem'
      );
      return;
    }
    if (!storedBytes) {
      showToast(
        lang === 'ar'
          ? `تعذر العثور على نسخة «${rec.fileName}» المحفوظة، فأُزيل من القائمة`
          : `The stored copy of "${rec.fileName}" is gone, so it was removed from the list`,
        'problem'
      );
      await removeRecentFileRecord(rec.id);
      removeViewPrefs(rec.id);
      void refreshRecentFiles();
      return;
    }

    await openTab(storedBytes, rec.fileName, {
      // The desktop and phone apps may only write to files they can reach, so their save asks for a place.
      fullPath: platform.files ? undefined : rec.desktopFilePath,
      initialPage: rec.lastPage || 1,
      restored: restoredEdits(rec),
      restoredIsUnsaved: rec.hasUnsavedEdits,
      recentId: rec.id,
      recentPath: rec.desktopFilePath,
    });
    if (movedAway) {
      showToast(
        __MOBILE__
          ? lang === 'ar'
            ? 'لم يعد التطبيق يصل إلى الملف الأصلي. هذه نسخة محفوظة داخل التطبيق، احفظها حيث تريد'
            : 'The app can no longer reach the original file. This is a copy kept in the app: save it where you like'
          : lang === 'ar'
            ? 'الملف الأصلي نُقل أو حُذف من مكانه. هذه نسخة محفوظة داخل البرنامج، احفظها حيث تريد'
            : 'The original file was moved or deleted. This is a copy kept in the app: save it where you like',
        'problem'
      );
    }
  };

  /** Closes tabs. Whatever has to be asked was asked before. */
  const removeTabs = async (ids: string[], options: { discardChanges?: boolean } = {}) => {
    const docs = openDocsRef.current;
    const closing = docs.filter((d) => ids.includes(d.id));
    const remaining = docs.filter((d) => !ids.includes(d.id));
    if (closing.length === 0) return;

    if (ids.includes(activeDocIdRef.current)) {
      flushViewPrefs();
      const index = docs.findIndex((d) => d.id === activeDocIdRef.current);
      const neighbour = remaining.find((d) => docs.indexOf(d) > index) ?? remaining[remaining.length - 1];
      if (!neighbour || !(await switchTab(neighbour.id))) flushSync(showNothing);
    }
    setOpenDocs((prev) => prev.filter((d) => !ids.includes(d.id)));
    ids.forEach((id) => placesRef.current.delete(id));
    // The entry in "Recent files" gets the final state now: its regular update waits a moment after each change.
    // All of them take their turn at once, before what they were read from may go.
    await Promise.all(
      closing
        .filter((tab) => recentIdByTabRef.current.has(tab.id))
        .map(async (tab) => {
          await rememberTab(tab, { asSaved: options.discardChanges });
          recentIdByTabRef.current.delete(tab.id);
        })
    );
    void refreshRecentFiles();
  };

  // The functions above, as they are after the last render: queued work starts later than the click that asked for it.
  const jobs = useLatest({ openTab, openFile, openRecent, switchTab, removeTabs });

  const openNewDocumentTab = useCallback(
    (bytes: Uint8Array, name: string, options?: OpenDocumentOptions) =>
      enqueue(() => jobs.current.openTab(bytes, name, options)),
    [enqueue, jobs]
  );
  const handleOpenRecentFile = useCallback(
    (rec: RecentPdfFileMeta) => enqueue(() => jobs.current.openRecent(rec)),
    [enqueue, jobs]
  );
  const handleSwitchDocumentTab = useCallback(
    (tabId: string) =>
      enqueue(async () => {
        if (await jobs.current.switchTab(tabId)) uiActions.setIsHomeShown(false);
      }),
    [enqueue, jobs]
  );
  const closeTabs = useCallback(
    (ids: string[], options?: { discardChanges?: boolean }) =>
      enqueue(() => jobs.current.removeTabs(ids, options)),
    [enqueue, jobs]
  );

  /** The user lets unsaved changes go without closing the tabs (the whole window is about to close). */
  const forgetUnsavedEdits = useCallback(
    async (ids: string[]) => {
      pauseUpdates();
      for (const tab of openDocsRef.current) {
        if (ids.includes(tab.id)) await rememberTab(tab, { asSaved: true });
      }
    },
    [rememberTab, pauseUpdates]
  );

  const getDocs = useCallback(() => openDocsRef.current, []);
  /** The "Recent files" entry of an open document. */
  const recentIdOfTab = __MOBILE__ ? (tabId: string) => recentIdByTabRef.current.get(tabId) : undefined;
  const getActiveDoc = useCallback(
    () => openDocsRef.current.find((d) => d.id === activeDocIdRef.current),
    []
  );

  /**
   * Queues work on the document that is on the screen now. When it is its turn and another document has come on the
   * screen meanwhile (a large file was still opening), it is dropped: it must not hit a file the user did not mean.
   */
  const enqueueForActiveDoc = useCallback(
    (job: (doc: OpenPdfDocumentTab) => Promise<void>): Promise<void> => {
      const meant = activeDocIdRef.current;
      return enqueue(async () => {
        const doc = getActiveDoc();
        if (!doc) return;
        if (doc.id === meant) return job(doc);
        showToast(
          useUiStore.getState().lang === 'ar'
            ? 'ظهر ملف آخر قبل أن ننفذ العملية، فلم نغيّر شيئاً. أعدها على الملف الذي تقصده'
            : 'Another file came on the screen first, so nothing was changed. Try again on the file you mean',
          'problem'
        );
      });
    },
    [enqueue, getActiveDoc]
  );

  // Tabs holding changes that were not saved yet (shown with a dot, guarded on close / leave)
  const unsavedTabIds = useMemo(
    () => new Set(openDocs.filter((d) => hasUnsavedChanges(d)).map((d) => d.id)),
    [openDocs]
  );

  // The browser must ask before the page is closed or reloaded with unsaved work. The desktop app asks in its own
  // window (`useDesktopShell`). What counts is what is on the screen at that moment, not what was drawn a moment before.
  const mayWarnBrowser = openDocs.length > 0 && !platform.desktop;
  useEffect(() => {
    if (!mayWarnBrowser) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (!openDocsRef.current.some(hasUnsavedChanges)) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [mayWarnBrowser]);

  /**
   * A tab was written to a file: `saved` is what was written, and the rest says where it is now. Its entry in "Recent
   * files" knows it when this is done, so the app may close right after.
   */
  const markTabSaved = useCallback(
    async (
      tabId: string,
      saved: DocEdits,
      place: Partial<
        Pick<
          OpenPdfDocumentTab,
          'fileName' | 'desktopFilePath' | 'fileHandle' | 'diskFingerprint' | 'contentInFile' | 'savedHere'
        >
      >,
      lockedFile?: Uint8Array
    ): Promise<void> => {
      let takenOver: Partial<RecentPdfFileMeta> = {};
      const newPath = place.desktopFilePath;
      const before = openDocsRef.current.find((d) => d.id === tabId);
      if (before && newPath && newPath !== before.desktopFilePath) {
        for (const other of openDocsRef.current) {
          if (other.id !== tabId && recentIdByTabRef.current.get(other.id) === newPath) letGoOfFile(other);
        }
        takenOver = followToNewFile(before, newPath);
        if (tabId === activeDocIdRef.current && pendingViewPrefsRef.current) {
          pendingViewPrefsRef.current.fileId = newPath; // it keeps the layout and the zoom it is shown with
          flushViewPrefs();
        }
      }
      // What is not known about the new place stays as it was: a file that is written over keeps its name.
      const known = Object.fromEntries(Object.entries(place).filter(([, value]) => value !== undefined));
      setOpenDocs((prev) =>
        prev.map((d) =>
          d.id === tabId
            ? {
                ...d,
                ...known,
                contentInFile: place.contentInFile,
                unconfirmedSave: undefined,
                // Changed pages while it was saved: what was written is no longer the version on the screen.
                savedState: parkUnless(saved, versionOf(d.pdfBytes)),
                savedSignature: editSignature(saved),
              }
            : d
        )
      );
      if (tabId === activeDocIdRef.current) {
        if (place.fileName !== undefined) setFileName(place.fileName);
        if (place.desktopFilePath !== undefined) setDesktopFilePath(place.desktopFilePath);
        if (place.fileHandle !== undefined) setFileHandle(place.fileHandle);
      }
      const after = openDocsRef.current.find((d) => d.id === tabId);
      if (after) await rememberTab(after, { lockedFile, patch: takenOver });
      void refreshRecentFiles();
    },
    [
      setOpenDocs,
      letGoOfFile,
      followToNewFile,
      flushViewPrefs,
      rememberTab,
      refreshRecentFiles,
      recentIdByTabRef,
    ]
  );

  /**
   * What is being written over the file, or was and is not confirmed: kept with the tab and, at once, with its entry, so
   * that it is known as our own also after the page was ended. Undefined takes it back.
   */
  const noteUnconfirmedSave = useCallback(
    async (tabId: string, unconfirmedSave: OpenPdfDocumentTab['unconfirmedSave']) => {
      flushSync(() =>
        setOpenDocs((prev) => prev.map((d) => (d.id === tabId ? { ...d, unconfirmedSave } : d)))
      );
      const after = openDocsRef.current.find((d) => d.id === tabId);
      if (after) await rememberTab(after);
    },
    [setOpenDocs, rememberTab]
  );

  const cannotRead = useCallback((name: string) => {
    showToast(
      useUiStore.getState().lang === 'ar'
        ? `تعذر قراءة الملف "${name}"، ربما نُقل أو حُذف أو ليس لديك إذن بقراءته`
        : `Could not read "${name}". It may have been moved or deleted, or you may not have permission`,
      'problem'
    );
  }, []);

  // Files opened from outside the app (double-click in the file manager, dropped on the desktop window, or the
  // installed PWA's file association) arrive through the platform layer.
  useEffect(
    () => platform.onExternalFileOpen((file) => enqueue(() => jobs.current.openFile(file)), cannotRead),
    [platform, enqueue, jobs, cannotRead]
  );

  // Open PDF files with the native dialog when the platform has one (so "save" can write back to them),
  // otherwise with the standard <input type=file>.
  const pickingRef = useRef(false);
  const cannotOpen = (err: unknown) => {
    console.error('Open dialog error:', err);
    showToast(lang === 'ar' ? 'تعذر فتح الملف' : 'Could not open the file', 'problem');
  };
  const handleTriggerOpenFilePicker = async () => {
    if (pickingRef.current) return; // the dialog is already open
    pickingRef.current = true;
    try {
      const opened = await platform.openFiles();
      if (opened === 'unsupported') {
        newTabFileInputRef.current?.click();
        return;
      }
      if (__MOBILE__) {
        // All take their place in the queue now, and the picker may be asked for again while they open.
        for (const file of opened) void enqueue(() => jobs.current.openFile(file)).catch(cannotOpen);
        return;
      }
      for (const file of opened) await enqueue(() => jobs.current.openFile(file));
    } catch (err) {
      cannotOpen(err);
    } finally {
      pickingRef.current = false;
    }
  };

  // Open 1 or Multiple PDF Files into Tabs from <input type="file"> or Drag-and-Drop
  const handleOpenFilesIntoTabs = async (files: FileList) => {
    let openedCount = 0;
    for (const file of Array.from(files) as (File & { path?: string })[]) {
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        try {
          const buffer = await file.arrayBuffer();
          await openNewDocumentTab(new Uint8Array(buffer), file.name, { fullPath: file.path || undefined });
          openedCount++;
        } catch {
          cannotRead(file.name);
          return;
        }
      }
    }
    if (openedCount > 1) {
      showToast(openedFiles(openedCount, lang));
    } else if (openedCount === 0) {
      showToast(lang === 'ar' ? 'الرجاء اختيار ملف بصيغة PDF' : 'Please select a valid PDF file', 'problem');
    }
  };

  const handleCreateBlankPdf = async () => {
    const { createBlankPdfDocumentBytes } = await loadPdfWriter();
    const bytes = await createBlankPdfDocumentBytes();
    await openNewDocumentTab(bytes, lang === 'ar' ? 'مستند-جديد-فارغ.pdf' : 'New-Blank-Document.pdf', {
      recentId: `file_new_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, // two of them may be equal
    });
    uiActions.setActiveTab('edit');
    showToast(lang === 'ar' ? 'تم إنشاء صفحة PDF بيضاء جديدة' : 'Created new blank PDF document');
  };

  const handleLoadSampleDocument = async () => {
    const { createSamplePdfBytes } = await import('../services/samplePdf'); // only when asked for
    const bytes = await createSamplePdfBytes(lang);
    await openNewDocumentTab(
      bytes,
      lang === 'ar' ? 'نموذج-استمارة-تفاعلية.pdf' : 'Sample-Interactive-Form.pdf'
    );
  };

  const cycleDocumentTab = (direction: 1 | -1) =>
    enqueue(async () => {
      const docs = openDocsRef.current;
      if (docs.length < 2) return;
      const index = docs.findIndex((d) => d.id === activeDocIdRef.current);
      await jobs.current.switchTab(docs[(index + direction + docs.length) % docs.length].id);
    });

  return {
    // documents and tabs
    openDocs,
    activeDocId,
    unsavedTabIds,
    getDocs,
    getActiveDoc,
    recentIdOfTab,
    handleSwitchDocumentTab,
    closeTabs,
    forgetUnsavedEdits,
    cycleDocumentTab,
    markTabSaved,
    noteUnconfirmedSave,
    // opening
    newTabFileInputRef,
    openNewDocumentTab,
    handleTriggerOpenFilePicker,
    handleOpenFilesIntoTabs,
    handleOpenRecentFile,
    handleCreateBlankPdf,
    handleLoadSampleDocument,
    // changing the pages of the active document
    enqueueForActiveDoc,
    replaceActiveDocument,
    // live state of the active document
    fileName,
    desktopFilePath,
    pdfBytes,
    pdfDoc,
    activePassword,
    passwordPrompt,
    promptForPassword,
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
    readTextNow,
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
    zoomAbout,
    pageWidths,
    fitWidth,
    fitPage,
  };
}
export type DocumentSession = ReturnType<typeof useDocumentSession>;
