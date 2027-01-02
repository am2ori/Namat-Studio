import { answerField } from '../services/formFields';
import { recalculate } from '../services/calculations';
import { useCallback, useRef, type ChangeEvent } from 'react';
import { isSecondPress } from '../services/pressedTwice';
import { flushSync } from 'react-dom';
import type { AppLanguage, DocSnapshot, KeptSnapshot, PdfAnnotation } from '../types/pdf';
import { readContent, versionOf, type PdfContent } from '../services/pdfContent';
import { pagesReplaced } from '../services/pageNumbers';
import { isNativeContent } from '../services/nativeCopy';
import { moveAnnotationPatch } from '../services/annotationGeometry';
import { boxOfShape, clearOf, pageInView, placeInView } from '../services/markPlacement';
import { recordChange, redoHistory, undoHistory } from '../state/history';
import { showToast, uiActions } from '../state/uiStore';
import type { DocumentSession } from './useDocumentSession';
import { useLatest } from './useLatest';

/** The PDF bytes a history entry keeps alive (annotation-only entries share the live document's). */
const historyBytesOf = (snapshot: KeptSnapshot): PdfContent => snapshot.pdfBytes;

/**
 * Everything the user does to the edits on a page: add, move, change, delete and duplicate annotations,
 * fill form fields, quick-insert marks, drop in a signature, stamp or image, and undo / redo all of it.
 */
export function useAnnotationActions({ session, lang }: { session: DocumentSession; lang: AppLanguage }) {
  const {
    pdfBytes,
    pdfDoc,
    annotations,
    formFields,
    history,
    selectedAnnotationId,
    currentPage,
    setAnnotations,
    setFormFields,
    setHistory,
    setSelectedAnnotationId,
    enqueueForActiveDoc,
    replaceActiveDocument,
    mainViewportRef,
  } = session;
  const { setActiveTab, setActiveTool } = uiActions;

  // The document as it is right now, readable from callbacks that must not depend on it (drag updates).
  const liveDocRef = useRef<DocSnapshot | null>(null);
  liveDocRef.current = pdfBytes ? { pdfBytes, annotations, formFields } : null;

  /**
   * Remembers `before` so the change about to happen can be undone. Changes with the same `key` that
   * follow each other quickly (typing, dragging) become one undo step.
   */
  const recordHistory = useCallback(
    (before: DocSnapshot | null, key?: string) => {
      if (!before) return;
      const now = Date.now();
      setHistory((h) => recordChange(h, before, { key, now, bytesOf: historyBytesOf }));
    },
    [setHistory]
  );

  /** The documents whose person was told that some fields have to be checked. */
  const toldRef = useRef(new Set<string>());
  const sayCalculatedElsewhere = useCallback(() => {
    const id = session.activeDocId;
    if (toldRef.current.has(id) || !formFields.some((f) => f.calculatedElsewhere)) return;
    toldRef.current.add(id);
    showToast(
      lang === 'ar'
        ? 'بعض حقول هذا النموذج يحسبها برنامج آخر ولا تُحسب هنا. راجعها'
        : 'Some fields of this form are calculated by another program, and not here. Check them',
      'problem'
    );
  }, [session.activeDocId, formFields, lang]);

  // Update interactive AcroForm field values
  const handleUpdateFormField = useCallback(
    (fieldId: string, value: string | boolean) => {
      recordHistory(liveDocRef.current, `field:${fieldId}`);
      setFormFields((prev) => recalculate(answerField(prev, fieldId, value)));
      sayCalculatedElsewhere();

      try {
        pdfDoc?.annotationStorage?.setValue(fieldId, { value });
      } catch {
        // ignore annotationStorage errors
      }
    },
    [pdfDoc, recordHistory, setFormFields, sayCalculatedElsewhere]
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
    showToast(lang === 'ar' ? 'تم تفريغ جميع الحقول التفاعلية' : 'All interactive form fields cleared');
  };

  // Annotation Mutation Helpers with Undo/Redo
  const pushHistory = (nextAnnotations: PdfAnnotation[]) => {
    recordHistory(liveDocRef.current);
    setAnnotations(nextAnnotations);
  };

  /** Adds all of them as one step, so that one undo takes them back together. */
  const handleAddAnnotations = (added: PdfAnnotation[]) => {
    recordHistory(liveDocRef.current);
    setAnnotations((prev) => [...prev, ...added]); // a picture is measured first: what came meanwhile stays
  };

  const handleAddAnnotation = (ann: PdfAnnotation) => handleAddAnnotations([ann]);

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
    // Not by which mark: after the first press the copy is the chosen one.
    if (!target || isSecondPress('duplicate-mark')) return;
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

  // Undo and redo wait for page operations that are still running, and go one step at a time.
  const latestHistory = useLatest(history);
  const step = (move: typeof undoHistory<KeptSnapshot>) =>
    enqueueForActiveDoc(async (open) => {
      const current = liveDocRef.current;
      const next = current && move(latestHistory.current, current);
      if (!next) return;
      const { state } = next;
      // A page operation replaced the PDF itself, so the old one is loaded again first; if that fails nothing changes.
      if (versionOf(state.pdfBytes) !== versionOf(current.pdfBytes)) {
        let bytes: PdfContent;
        try {
          // A phone's native copy is read in parts as it is; a blob becomes an array again.
          bytes =
            __MOBILE__ && isNativeContent(state.pdfBytes)
              ? state.pdfBytes
              : await readContent(state.pdfBytes);
        } catch (err) {
          console.error('Could not read the earlier version:', err);
          showToast(
            lang === 'ar' ? 'تعذرت قراءة النسخة السابقة' : 'The earlier version could not be read',
            'problem'
          );
          return;
        }
        const shown = await replaceActiveDocument(bytes, () => {
          pagesReplaced(open.id);
          return state;
        });
        if (!shown) return;
      }
      flushSync(() => {
        setHistory(next.history);
        setAnnotations(state.annotations);
        setFormFields(state.formFields);
        setSelectedAnnotationId(null);
      });
    });

  const handleUndo = () => step(undoHistory);
  const handleRedo = () => step(redoHistory);

  /**
   * The page and the place on it where a new mark of this size is in view, and does not lie on another's middle: one
   * would hide the other.
   */
  const whereToPut = (width: number, height: number) => {
    const view = mainViewportRef.current;
    const shown = view && pageInView(view);
    const { pageNumber, ...place } = shown
      ? {
          pageNumber: shown.pageNumber,
          ...placeInView(shown.page, view.getBoundingClientRect(), width, height),
        }
      : { pageNumber: currentPage, x: 0.5 - width / 2, y: 0.5 - height / 2 };
    // Read when asked: a picture is measured first, and marks may have come meanwhile.
    const there = (liveDocRef.current?.annotations ?? []).filter((a) => a.pageNumber === pageNumber);
    return { pageNumber, ...clearOf(place, { width, height }, there) };
  };

  // Quick 1-Click Form Fillers (Checkmark ✓, Cross ✗, Today's Date)
  const handleQuickInsertSymbolOrDate = (kind: 'check' | 'cross' | 'date') => {
    if (isSecondPress(kind)) return;
    const todayStr = new Date().toLocaleDateString(lang === 'ar' ? 'ar-SA' : 'en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const textVal = kind === 'check' ? '✓' : kind === 'cross' ? '✗' : todayStr;
    const colorVal = kind === 'check' ? '#16a34a' : kind === 'cross' ? '#dc2626' : '#0f172a';
    const w = kind === 'date' ? 0.22 : 0.06;
    const h = 0.055;

    const newAnn: PdfAnnotation = {
      id: `ann_${Date.now()}`,
      ...whereToPut(w, h),
      type: 'text',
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

  // A signature, a stamp or an uploaded picture, onto the part of the page that is on the screen.
  const insertGraphicOnCurrentPage = async (
    type: 'signature' | 'stamp' | 'image',
    dataUrl: string,
    defaultW = 0.3,
    defaultH = 0.11
  ) => {
    const picture = new Image();
    picture.src = dataUrl;
    // A picture that cannot be measured keeps the default box.
    await picture.decode().catch((err: unknown) => console.warn('Could not measure a picture:', err));
    // The bars of editing take room from the page: they are there before the page is measured.
    flushSync(() => {
      setActiveTool('select');
      setActiveTab('edit');
    });
    const view = mainViewportRef.current;
    const shown = view && pageInView(view);
    const size =
      shown && picture.naturalWidth
        ? boxOfShape({ width: picture.naturalWidth, height: picture.naturalHeight }, shown.page, defaultW)
        : { width: defaultW, height: defaultH };
    const newAnn: PdfAnnotation = {
      id: `ann_${Date.now()}`,
      ...whereToPut(size.width, size.height),
      type,
      ...size,
      color: '#000000',
      opacity: 1,
      strokeWidth: 1,
      fontSize: 16,
      imageDataUrl: dataUrl,
      // Loaded with whatever drew the stamp, so it is here already.
      ...(type === 'stamp' ? { text: (await import('../services/stamps')).stampWords(dataUrl) } : {}),
      createdAt: Date.now(),
    };
    handleAddAnnotation(newAnn);
    setSelectedAnnotationId(newAnn.id);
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

  // The picture is drawn anew before it goes onto the page, which takes a moment: what is on the page by then counts.
  const latestInsert = useLatest(insertGraphicOnCurrentPage);
  const insertPicture = async (picture: Blob | string) => {
    try {
      const { cleanPicture } = await import('../services/cleanPicture');
      const clean = await cleanPicture(picture);
      latestInsert.current('image', clean, 0.32, 0.2);
    } catch (err) {
      console.warn('Could not read the picture:', err);
      showToast(lang === 'ar' ? 'تعذرت قراءة الصورة' : 'Could not read the picture', 'problem');
    }
  };

  const handleUploadImageAnnotation = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void insertPicture(file);
    e.target.value = '';
  };

  return {
    recordHistory,
    handleUpdateFormField,
    handleClearAllFormFields,
    handleAddAnnotation,
    handleAddAnnotations,
    handleUpdateAnnotation,
    handleDeleteAnnotation,
    handleDuplicateAnnotation,
    handleUndo,
    handleRedo,
    handleQuickInsertSymbolOrDate,
    insertGraphicOnCurrentPage,
    handleUploadImageAnnotation,
    insertPicture,
  };
}
