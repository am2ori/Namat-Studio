import {
  loadPdfJsDocument,
  extractAllFormFields,
  destroyPdfDocument,
  exportFlattenedPdfBytes,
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
} from '../services/pdfEngine';
import { getPlatform } from '../platform';
import { activeTabOf, setDoc, setView, useDocStore } from '../state/documentStore';
import { computeFitScale } from '../state/viewport';
import { populateThumbnailsAndText } from '../state/thumbnails';
import { say, setUi, showToast, useUiStore } from '../state/uiStore';
import { jumpToPage } from './navigation';

// The text engine used to draw the pages. Fixed for now (the vector-font option is not exposed).
const USE_VECTOR_FONT_ENGINE = false;

const activeTab = () => activeTabOf(useDocStore.getState());

/** Puts the changed bytes of the open document on screen: new pages, new count, new thumbnails. */
export async function reloadCurrentTabBytes(bytes: Uint8Array): Promise<void> {
  try {
    const doc = await loadPdfJsDocument(bytes, USE_VECTOR_FONT_ENGINE);
    const firstPage = await doc.getPage(Math.min(activeTab()?.currentPage ?? 1, doc.numPages));
    const vp = firstPage.getViewport({ scale: 1 });

    setDoc.pdfBytes(bytes);
    setView.pdfDoc(doc);
    setDoc.totalPages(doc.numPages);
    setDoc.currentPage((prev) => Math.min(Math.max(1, prev), doc.numPages));
    setView.basePageWidth(vp.width);
    if (useDocStore.getState().isAutoFit) {
      setView.scale(computeFitScale(vp.width, useUiStore.getState().pageViewMode));
    }

    void populateThumbnailsAndText(doc);
  } catch (err) {
    console.error('Failed to reload PDF bytes:', err);
    showToast(say('تعذر تحديث صفحات الملف', 'Failed to reload PDF pages'));
  }
}

export async function rotatePage(pageNum: number, delta: 90 | -90): Promise<void> {
  const tab = activeTab();
  if (!tab) return;
  const updated = await rotatePageBytes(tab.pdfBytes, pageNum, delta);
  setDoc.annotations((prev) => rotateAnnotationsForPage(prev, pageNum, delta));
  setDoc.formFields((prev) => rotateFormFieldsForPage(prev, pageNum, delta));
  await reloadCurrentTabBytes(updated);
  showToast(say(`تم تدوير الصفحة ${pageNum}`, `Rotated page ${pageNum}`));
}

export async function rotateAllPages(delta: 90 | -90): Promise<void> {
  const tab = activeTab();
  if (!tab) return;
  const total = tab.totalPages;
  const updated = await rotateAllPagesBytes(tab.pdfBytes, delta);
  setDoc.annotations((prev) => {
    let next = prev;
    for (let p = 1; p <= total; p++) next = rotateAnnotationsForPage(next, p, delta);
    return next;
  });
  setDoc.formFields((prev) => {
    let next = prev;
    for (let p = 1; p <= total; p++) next = rotateFormFieldsForPage(next, p, delta);
    return next;
  });
  await reloadCurrentTabBytes(updated);
  showToast(say('تم تدوير جميع صفحات المستند', 'Rotated all pages'));
}

export async function deletePage(pageNum: number): Promise<void> {
  const tab = activeTab();
  if (!tab) return;
  try {
    const updated = await deletePageBytes(tab.pdfBytes, pageNum);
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
    showToast(say(`تم حذف الصفحة ${pageNum}`, `Deleted page ${pageNum}`));
  } catch (err) {
    showToast(err instanceof Error && err.message ? err.message : 'Error');
  }
}

export async function duplicatePage(pageNum: number): Promise<void> {
  const tab = activeTab();
  if (!tab) return;
  const updated = await duplicatePageBytes(tab.pdfBytes, pageNum);
  setDoc.annotations((prev) => remapAnnotationsOnPageDuplicate(prev, pageNum));
  setDoc.formFields((prev) => remapAnnotationsOnPageDuplicate(prev, pageNum));
  await reloadCurrentTabBytes(updated);
  showToast(say(`تم تكرار الصفحة ${pageNum}`, `Duplicated page ${pageNum}`));
}

export async function movePage(fromPage: number, toPage: number): Promise<void> {
  const tab = activeTab();
  if (!tab) return;
  const updated = await movePageBytes(tab.pdfBytes, fromPage, toPage);
  setDoc.annotations((prev) => remapAnnotationsOnPageMove(prev, fromPage, toPage));
  setDoc.formFields((prev) => remapAnnotationsOnPageMove(prev, fromPage, toPage));
  await reloadCurrentTabBytes(updated);
  jumpToPage(toPage);
  showToast(say(`تم نقل الصفحة ${fromPage} إلى موضع ${toPage}`, `Moved page ${fromPage} to ${toPage}`));
}

export async function insertBlankPage(afterPage: number): Promise<void> {
  const tab = activeTab();
  if (!tab) return;
  const updated = await insertBlankPageBytes(tab.pdfBytes, afterPage);
  setDoc.annotations((prev) => remapAnnotationsOnPageInsert(prev, afterPage));
  setDoc.formFields((prev) => remapAnnotationsOnPageInsert(prev, afterPage));
  await reloadCurrentTabBytes(updated);
  jumpToPage(afterPage + 1);
  showToast(say('تم إضافة صفحة بيضاء جديدة', 'Inserted blank page'));
}

export async function mergeFiles(files: FileList): Promise<void> {
  const tab = activeTab();
  if (!tab) return;
  const extraBuffers: Uint8Array[] = [];
  for (let i = 0; i < files.length; i++) {
    extraBuffers.push(new Uint8Array(await files[i].arrayBuffer()));
  }
  const pagesBefore = tab.totalPages;
  const merged = await mergePdfFilesBytes(tab.pdfBytes, extraBuffers);

  // The merged-in pages may carry form fields: find them so they can be filled like the rest.
  // Their ids come from other files and could clash with ours, so they get their own prefix.
  const mergedDoc = await loadPdfJsDocument(merged, USE_VECTOR_FONT_ENGINE);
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
  showToast(say(`تم دمج ${files.length} ملف بنجاح!`, `Merged ${files.length} PDF files!`));
}

export async function extractPages(pageNums: number[]): Promise<void> {
  const tab = activeTab();
  if (!tab) return;
  setUi.isExporting(true);
  try {
    // The extracted pages are a new document: build it from those pages of the original, carry over the
    // edits that sit on them (renumbered to their new position), then export it like any other document.
    // So the watermark and page numbers are drawn for the new document ("1 / 3"), not the old one ("5 / 20").
    const valid = pageNums.filter((n) => n >= 1 && n <= tab.totalPages);
    const pagesOnly = await extractPagesBytes(tab.pdfBytes, pageNums);
    const extracted = await exportFlattenedPdfBytes(
      pagesOnly,
      remapAnnotationsOnPagesExtract(tab.annotations, pageNums),
      remapAnnotationsOnPagesExtract(tab.formFields, pageNums),
      tab.watermark,
      tab.pageNumbers,
      tab.metadata
    );
    await verifyPdfOutput(extracted, valid.length);
    getPlatform().download(extracted, `${(tab.fileName || 'Document').replace(/\.pdf$/i, '')}-extracted.pdf`);
    showToast(say('تم استخراج وتحميل الصفحات المحددة بنجاح!', 'Extracted selected pages successfully!'));
  } catch (err) {
    showToast(err instanceof Error && err.message ? err.message : 'Error');
  } finally {
    setUi.isExporting(false);
  }
}
