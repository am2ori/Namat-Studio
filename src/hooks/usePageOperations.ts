import type { Dispatch, SetStateAction } from 'react';
import type { AppLanguage, DocSnapshot, PdfAnnotation, PdfFormField } from '../types/pdf';
import {
  deletePageBytes,
  destroyPdfDocument,
  duplicatePageBytes,
  extractAllFormFields,
  insertBlankPageBytes,
  loadPdfJsDocument,
  mergePdfFilesBytes,
  movePageBytes,
  remapAnnotationsOnPageDuplicate,
  remapAnnotationsOnPageInsert,
  remapAnnotationsOnPageMove,
  rotateAllPagesBytes,
  rotateAnnotationsForPage,
  rotateFormFieldsForPage,
  rotatePageBytes,
} from '../services/pdfEngine';
import { showToast } from '../state/uiStore';

export interface PageOperationsDeps {
  pdfBytes: Uint8Array | null;
  password?: string;
  annotations: PdfAnnotation[];
  formFields: PdfFormField[];
  totalPages: number;
  lang: AppLanguage;
  useVectorFontEngine: boolean;
  setAnnotations: Dispatch<SetStateAction<PdfAnnotation[]>>;
  setFormFields: Dispatch<SetStateAction<PdfFormField[]>>;
  /** Shows new bytes in the active tab; false when they could not be loaded. */
  reloadCurrentTabBytes: (bytes: Uint8Array) => Promise<boolean>;
  /** Remembers the state before a change so it can be undone. */
  recordHistory: (before: DocSnapshot | null, key?: string) => void;
  jumpToPage: (page: number) => void;
}

/**
 * Rotate, delete, duplicate, move, insert and merge pages. Each one changes the PDF, remaps the edits
 * that sit on the moved pages, and records an undo step.
 */
export function usePageOperations({
  pdfBytes,
  password,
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
}: PageOperationsDeps) {
  // Page Organization Operations
  const handleRotatePage = async (pageNum: number, delta: 90 | -90) => {
    if (!pdfBytes) return;
    const updated = await rotatePageBytes(pdfBytes, pageNum, delta, password);
    recordHistory({ pdfBytes, annotations, formFields });
    setAnnotations((prev) => rotateAnnotationsForPage(prev, pageNum, delta));
    setFormFields((prev) => rotateFormFieldsForPage(prev, pageNum, delta));
    await reloadCurrentTabBytes(updated);
    showToast(lang === 'ar' ? `تم تدوير الصفحة ${pageNum}` : `Rotated page ${pageNum}`);
  };

  const handleRotateAllPages = async (delta: 90 | -90) => {
    if (!pdfBytes) return;
    const updated = await rotateAllPagesBytes(pdfBytes, delta, password);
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
      const updated = await deletePageBytes(pdfBytes, pageNum, password);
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
    const updated = await duplicatePageBytes(pdfBytes, pageNum, password);
    recordHistory({ pdfBytes, annotations, formFields });
    setAnnotations((prev) => remapAnnotationsOnPageDuplicate(prev, pageNum));
    setFormFields((prev) => remapAnnotationsOnPageDuplicate(prev, pageNum));
    await reloadCurrentTabBytes(updated);
    showToast(lang === 'ar' ? `تم تكرار الصفحة ${pageNum}` : `Duplicated page ${pageNum}`);
  };

  const handleMovePage = async (fromPage: number, toPage: number) => {
    if (!pdfBytes) return;
    const updated = await movePageBytes(pdfBytes, fromPage, toPage, password);
    recordHistory({ pdfBytes, annotations, formFields });
    setAnnotations((prev) => remapAnnotationsOnPageMove(prev, fromPage, toPage));
    setFormFields((prev) => remapAnnotationsOnPageMove(prev, fromPage, toPage));
    await reloadCurrentTabBytes(updated);
    jumpToPage(toPage);
    showToast(
      lang === 'ar' ? `تم نقل الصفحة ${fromPage} إلى موضع ${toPage}` : `Moved page ${fromPage} to ${toPage}`
    );
  };

  const handleInsertBlankPage = async (afterPage: number) => {
    if (!pdfBytes) return;
    const updated = await insertBlankPageBytes(pdfBytes, afterPage, password);
    recordHistory({ pdfBytes, annotations, formFields });
    setAnnotations((prev) => remapAnnotationsOnPageInsert(prev, afterPage));
    setFormFields((prev) => remapAnnotationsOnPageInsert(prev, afterPage));
    await reloadCurrentTabBytes(updated);
    jumpToPage(afterPage + 1);
    showToast(lang === 'ar' ? 'تم إضافة صفحة بيضاء جديدة' : 'Inserted blank page');
  };

  const handleMergeFiles = async (files: FileList) => {
    if (!pdfBytes) return;
    try {
      const extraBuffers: Uint8Array[] = [];
      for (let i = 0; i < files.length; i++) {
        const buf = await files[i].arrayBuffer();
        extraBuffers.push(new Uint8Array(buf));
      }
      const pagesBefore = totalPages;
      const merged = await mergePdfFilesBytes(pdfBytes, extraBuffers, password);
      recordHistory({ pdfBytes, annotations, formFields });

      // The merged-in pages may carry form fields: find them so they can be filled like the rest.
      // Their ids come from other files and could clash with ours, so they get their own prefix.
      const mergedDoc = await loadPdfJsDocument(merged, useVectorFontEngine, password);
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
      showToast(lang === 'ar' ? `تم دمج ${files.length} ملف بنجاح!` : `Merged ${files.length} PDF files!`);
    } catch (err) {
      console.error('Merge PDF error:', err);
      showToast(
        lang === 'ar'
          ? 'تعذر دمج الملف، تأكد أنه ملف PDF سليم وغير محمي بكلمة مرور'
          : 'Could not merge file. Make sure it is a valid, unlocked PDF'
      );
    }
  };

  return {
    handleRotatePage,
    handleRotateAllPages,
    handleDeletePage,
    handleDuplicatePage,
    handleMovePage,
    handleInsertBlankPage,
    handleMergeFiles,
  };
}
