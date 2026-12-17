import { useCallback, useRef, type ChangeEvent, type Dispatch, type SetStateAction } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import type { AppLanguage, DocSnapshot, PdfAnnotation, PdfFormField } from '../types/pdf';
import { moveAnnotationPatch } from '../services/annotationGeometry';
import { recordChange, redoHistory, undoHistory, type History } from '../state/history';
import { showToast, uiActions } from '../state/uiStore';

/** The PDF bytes a history entry keeps alive (annotation-only entries share the live document's). */
const historyBytesOf = (snapshot: DocSnapshot): Uint8Array => snapshot.pdfBytes;

export interface AnnotationActionsDeps {
  pdfBytes: Uint8Array | null;
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  annotations: PdfAnnotation[];
  formFields: PdfFormField[];
  history: History<DocSnapshot>;
  selectedAnnotationId: string | null;
  currentPage: number;
  lang: AppLanguage;
  setAnnotations: Dispatch<SetStateAction<PdfAnnotation[]>>;
  setFormFields: Dispatch<SetStateAction<PdfFormField[]>>;
  setHistory: Dispatch<SetStateAction<History<DocSnapshot>>>;
  setSelectedAnnotationId: (id: string | null) => void;
  /** Shows other PDF bytes in the active tab (an undone page operation); false when they cannot be loaded. */
  reloadCurrentTabBytes: (bytes: Uint8Array) => Promise<boolean>;
}

/**
 * Everything the user does to the edits on a page: add, move, change, delete and duplicate annotations,
 * fill form fields, quick-insert marks, drop in a signature, stamp or image, and undo / redo all of it.
 */
export function useAnnotationActions({
  pdfBytes,
  pdfDoc,
  annotations,
  formFields,
  history,
  selectedAnnotationId,
  currentPage,
  lang,
  setAnnotations,
  setFormFields,
  setHistory,
  setSelectedAnnotationId,
  reloadCurrentTabBytes,
}: AnnotationActionsDeps) {
  const { setActiveTab, setActiveTool } = uiActions;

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
  }, [setHistory]);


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
    [pdfDoc, recordHistory, setFormFields]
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
    [recordHistory, setAnnotations]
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

  const handleUploadImageAnnotation = (e: ChangeEvent<HTMLInputElement>) => {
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

  return {
    recordHistory,
    handleUpdateFormField,
    handleClearAllFormFields,
    handleAddAnnotation,
    handleUpdateAnnotation,
    handleDeleteAnnotation,
    handleDuplicateAnnotation,
    handleUndo,
    handleRedo,
    handleQuickInsertSymbolOrDate,
    insertGraphicOnCurrentPage,
    handleUploadImageAnnotation,
  };
}
