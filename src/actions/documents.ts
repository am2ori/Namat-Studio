import {
  createBlankPdfDocumentBytes,
  createSamplePdfBytes,
  extractAllFormFields,
  loadPdfJsDocument,
  renderPageThumbnail,
} from '../services/pdfEngine';
import { makeRecentFileId } from '../services/fileFingerprint';
import { editSignature, hasUnsavedChanges } from '../services/dirtyState';
import { clickPdfInput } from '../services/fileChooser';
import { getRecentFileBytes, requestPersistentStorage, saveRecentFileRecord } from '../services/recentFilesDb';
import { getPlatform, type WritableFileHandle } from '../platform';
import {
  DEFAULT_PAGE_NUMBERS,
  DEFAULT_WATERMARK,
  VIEW_RESET,
  setView,
  useDocStore,
} from '../state/documentStore';
import { persistedRecentBytes, recentIdByTab, refreshRecentFiles, removeRecentFile } from '../state/recentFiles';
import { discardThumbnails, populateThumbnailsAndText } from '../state/thumbnails';
import { say, setUi, showToast, useUiStore } from '../state/uiStore';
import { computeFitScale } from '../state/viewport';
import type { OpenPdfDocumentTab, PdfAnnotation, PdfDocumentMetadata, PdfFormField, RecentPdfFileMeta } from '../types/pdf';
import { APP_AUTHOR, APP_WEBSITE_LABEL } from '../version';

// The "vector fonts" engine option of the PDF renderer; no screen changes it today.
const USE_VECTOR_FONT_ENGINE = false;

export interface OpenTabOptions {
  fullPath?: string;
  handle?: WritableFileHandle;
  initialPage?: number;
  restoredAnnotations?: PdfAnnotation[];
  restoredFormFields?: PdfFormField[];
  /** Key in "Recent files" when reopening one of its entries (keeps the same entry). */
  recentId?: string;
}

/** Opens a PDF in a new tab, makes it the one on screen and remembers it in "Recent files". */
export async function openDocumentTab(bytes: Uint8Array, name: string, options?: OpenTabOptions): Promise<void> {
  try {
    const doc = await loadPdfJsDocument(bytes, USE_VECTOR_FONT_ENGINE);
    const startPage = Math.max(1, Math.min(doc.numPages, options?.initialPage || 1));
    const firstPage = await doc.getPage(startPage);
    const vp = firstPage.getViewport({ scale: 1 });
    const restoredFields = options?.restoredFormFields && options.restoredFormFields.length > 0;
    const extractedFields = restoredFields ? options!.restoredFormFields! : await extractAllFormFields(doc);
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
    const pristineFields = restoredFields ? await extractAllFormFields(doc) : extractedFields;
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
    recentIdByTab.set(newTabId, recId);

    // One update: the new tab, and everything shown of it, appear together
    useDocStore.setState((state) => ({
      tabs: [...state.tabs, newTab],
      activeId: newTabId,
      pdfDoc: doc,
      basePageWidth: vp.width,
      scale: computeFitScale(vp.width, useUiStore.getState().pageViewMode),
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
        say(
          `تم اكتشاف ${extractedFields.length} حقل تفاعلي قابل للتعبئة المباشرة ✓`,
          `Detected ${extractedFields.length} interactive fillable form fields ✓`
        )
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
    persistedRecentBytes.set(recId, bytes);
    void refreshRecentFiles();
    void requestPersistentStorage(); // ask the browser to keep these files (once per page load)

    void populateThumbnailsAndText(doc);
  } catch (err) {
    console.error('Error opening PDF tab:', err);
    showToast(
      say(
        `تعذر فتح الملف "${name}"، تأكد أنه ملف PDF سليم`,
        `Could not open "${name}", please verify it is a valid PDF`
      )
    );
  }
}

/** Reopens a file from the "Recent files" list (or shows its tab when it is already open). */
export async function openRecentFile(rec: RecentPdfFileMeta): Promise<void> {
  const existingTab = useDocStore
    .getState()
    .tabs.find(
      (d) =>
        recentIdByTab.get(d.id) === rec.id || (rec.desktopFilePath && d.desktopFilePath === rec.desktopFilePath)
    );
  if (existingTab) {
    await switchToTab(existingTab.id);
    return;
  }

  const storedBytes = await getRecentFileBytes(rec.id);
  if (!storedBytes) {
    showToast(
      say(
        `تعذر العثور على نسخة «${rec.fileName}» المحفوظة، فأُزيل من القائمة`,
        `The stored copy of "${rec.fileName}" is gone, so it was removed from the list`
      )
    );
    await removeRecentFile(rec.id);
    return;
  }

  await openDocumentTab(storedBytes, rec.fileName, {
    fullPath: rec.desktopFilePath,
    initialPage: rec.lastPage || 1,
    restoredAnnotations: rec.annotations || [],
    restoredFormFields: rec.formFields || [],
    recentId: rec.id,
  });
}

/**
 * Shows another open tab. `closing` is a tab to remove in the same update (closing the one on screen).
 * Returns false when the other file could not be loaded; then nothing changes.
 */
export async function switchToTab(tabId: string, closing?: string): Promise<boolean> {
  if (tabId === useDocStore.getState().activeId && !closing) return true;
  const target = useDocStore.getState().tabs.find((d) => d.id === tabId);
  if (!target) return false;

  try {
    const doc = await loadPdfJsDocument(target.pdfBytes, USE_VECTOR_FONT_ENGINE);
    const page = await doc.getPage(Math.min(target.currentPage, doc.numPages));
    const vp = page.getViewport({ scale: 1 });

    // One update: the other tab and everything shown of it appear together
    useDocStore.setState((state) => ({
      tabs: closing ? state.tabs.filter((d) => d.id !== closing) : state.tabs,
      activeId: target.id,
      pdfDoc: doc,
      basePageWidth: vp.width,
      scale: computeFitScale(vp.width, useUiStore.getState().pageViewMode),
      pageInputText: String(target.currentPage),
      ...VIEW_RESET,
    }));

    void populateThumbnailsAndText(doc);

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
}

/** Closes a tab; asks first when it holds changes that were not saved. */
export async function closeTab(tabId: string): Promise<void> {
  const tab = useDocStore.getState().tabs.find((d) => d.id === tabId);
  if (tab && hasUnsavedChanges(tab)) {
    const ok = await getPlatform().confirm(
      say(
        `في الملف «${tab.fileName}» تعديلات غير محفوظة. هل تريد إغلاقه وفقدانها؟`,
        `"${tab.fileName}" has unsaved changes. Close it and lose them?`
      )
    );
    if (!ok) return;
  }
  // read again: the tabs may have changed while the question was open
  const remaining = useDocStore.getState().tabs.filter((d) => d.id !== tabId);

  if (remaining.length === 0) {
    recentIdByTab.delete(tabId);
    discardThumbnails();
    useDocStore.setState({ tabs: [], activeId: '', pdfDoc: null, thumbnails: [], ...VIEW_RESET });
    return;
  }

  if (tabId !== useDocStore.getState().activeId) {
    recentIdByTab.delete(tabId);
    useDocStore.setState((state) => ({ tabs: state.tabs.filter((d) => d.id !== tabId) }));
    return;
  }

  // Closing the tab on screen: show the last remaining one, and remove this one in the same update
  const nextActive = remaining[remaining.length - 1];
  if (await switchToTab(nextActive.id, tabId)) recentIdByTab.delete(tabId);
}

/**
 * Opens PDF files with the native dialog when the platform has one (so "save" can write back to them).
 * Where it has none, `fallbackToInput` is called so the page can show the standard file chooser.
 */
export async function openFilePicker(fallbackToInput: () => void): Promise<void> {
  const opened = await getPlatform().openFiles();
  if (opened === 'unsupported') {
    fallbackToInput();
    return;
  }
  for (const file of opened) {
    await openDocumentTab(file.bytes, file.name, { handle: file.handle });
  }
}

/** Opens one or several PDF files into tabs (file chooser or drag-and-drop). */
export async function openFilesIntoTabs(files: FileList | File[]): Promise<void> {
  let openedCount = 0;
  for (let i = 0; i < files.length; i++) {
    const file = files[i] as File & { path?: string };
    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      const buffer = await file.arrayBuffer();
      await openDocumentTab(new Uint8Array(buffer), file.name, { fullPath: file.path || undefined });
      openedCount++;
    }
  }
  if (openedCount > 1) {
    showToast(say(`تم فتح ${openedCount} ملفات PDF في تبويبات!`, `Opened ${openedCount} PDF files in tabs!`));
  } else if (openedCount === 0) {
    showToast(say('الرجاء اختيار ملف بصيغة PDF', 'Please select a valid PDF file'));
  }
}

export async function createBlankDocument(): Promise<void> {
  const bytes = await createBlankPdfDocumentBytes();
  await openDocumentTab(bytes, say('مستند-جديد-فارغ.pdf', 'New-Blank-Document.pdf'));
  setUi.activeTab('edit');
  showToast(say('تم إنشاء صفحة PDF بيضاء جديدة', 'Created new blank PDF document'));
}

export async function loadSampleDocument(): Promise<void> {
  const bytes = await createSamplePdfBytes();
  await openDocumentTab(bytes, say('نموذج-استمارة-تفاعلية.pdf', 'Sample-Interactive-Form.pdf'));
}

/**
 * Files opened from outside the app (Windows Explorer via the desktop host, or the installed PWA's
 * file association) arrive through the platform layer; each one opens in a new tab.
 */
export function listenForExternalFiles(): () => void {
  return getPlatform().onExternalFileOpen((file) =>
    openDocumentTab(file.bytes, file.name, { fullPath: file.fullPath, handle: file.handle })
  );
}

/** "Open": the native file dialog where there is one, otherwise the browser's file chooser. */
export function chooseFiles(): Promise<void> {
  return openFilePicker(clickPdfInput);
}

/** Closes the tab on screen (asks first when it holds unsaved changes). */
export function closeActiveTab(): Promise<void> {
  return closeTab(useDocStore.getState().activeId);
}
