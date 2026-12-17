import type { PdfAnnotation } from '../types/pdf';
import { moveAnnotationPatch } from '../services/annotationGeometry';
import { commitChange, redo as redoState, undo as undoState, type HistoryState } from '../services/history';
import { activeTabOf, setDoc, setView, useDocStore } from '../state/documentStore';
import { say, setUi, showToast, useUiStore } from '../state/uiStore';

const activeTab = () => activeTabOf(useDocStore.getState());

/** Applies a history step to the active tab in one update (annotations and both stacks together). */
function applyHistory(change: (state: HistoryState) => HistoryState): void {
  useDocStore.setState((state) => {
    const tab = activeTabOf(state);
    if (!tab) return state;
    const next = change({ annotations: tab.annotations, undoStack: tab.undoStack, redoStack: tab.redoStack });
    if (next.annotations === tab.annotations) return state;
    return { tabs: state.tabs.map((t) => (t.id === tab.id ? { ...t, ...next } : t)) };
  });
}

export function addAnnotation(annotation: PdfAnnotation): void {
  applyHistory((state) => commitChange(state, [...state.annotations, annotation]));
}

/** A live change (dragging, typing): applied at once, not a step of its own in the history. */
export function updateAnnotation(id: string, patch: Partial<PdfAnnotation>): void {
  setDoc.annotations((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
}

export function deleteAnnotation(id: string): void {
  applyHistory((state) => commitChange(state, state.annotations.filter((a) => a.id !== id)));
  if (useDocStore.getState().selectedAnnotationId === id) setView.selectedAnnotationId(null);
  showToast(say('تم حذف العنصر', 'Item deleted'));
}

export function duplicateAnnotation(id: string): void {
  const target = activeTab()?.annotations.find((a) => a.id === id);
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
  addAnnotation(copy);
  setView.selectedAnnotationId(copy.id);
  showToast(say('تم تكرار العنصر', 'Item duplicated'));
}

export function undo(): void {
  applyHistory(undoState);
  setView.selectedAnnotationId(null);
}

export function redo(): void {
  applyHistory(redoState);
  setView.selectedAnnotationId(null);
}

/** Quick 1-click fillers: a check mark, a cross, or today's date in the middle of the current page. */
export function quickInsert(kind: 'check' | 'cross' | 'date'): void {
  const tab = activeTab();
  if (!tab) return;
  const { lang } = useUiStore.getState();
  const todayStr = new Date().toLocaleDateString(lang === 'ar' ? 'ar-SA' : 'en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const text = kind === 'check' ? '✓' : kind === 'cross' ? '✗' : todayStr;
  const color = kind === 'check' ? '#16a34a' : kind === 'cross' ? '#dc2626' : '#0f172a';
  const w = kind === 'date' ? 0.22 : 0.06;
  const h = 0.055;

  const annotation: PdfAnnotation = {
    id: `ann_${Date.now()}`,
    pageNumber: tab.currentPage,
    type: 'text',
    x: 0.5 - w / 2,
    y: 0.5 - h / 2,
    width: w,
    height: h,
    color,
    backgroundColor: 'transparent',
    opacity: 1,
    strokeWidth: 2,
    fontSize: kind === 'date' ? 16 : 26,
    text,
    createdAt: Date.now(),
  };
  addAnnotation(annotation);
  setView.selectedAnnotationId(annotation.id);
  setUi.activeTool('select');
  showToast(say('تمت الإضافة! اسحب العنصر للمكان المطلوب على الورقة', 'Added! Drag the item to position it on the page'));
}

/** Sets a form field's value (a radio button switches off the others of its group). */
export function updateFormField(fieldId: string, value: string | boolean): void {
  setDoc.formFields((prev) => {
    const target = prev.find((f) => f.id === fieldId);
    if (!target) return prev;

    if (target.fieldType === 'radio' && value === true) {
      return prev.map((f) => {
        if (f.id === fieldId) return { ...f, value: true };
        if (f.fieldType === 'radio' && f.fieldName === target.fieldName) return { ...f, value: false };
        return f;
      });
    }

    return prev.map((f) => (f.id === fieldId ? { ...f, value } : f));
  });

  try {
    useDocStore.getState().pdfDoc?.annotationStorage?.setValue(fieldId, { value });
  } catch {
    // ignore annotationStorage errors
  }
}

/** Resets every form field to empty / unchecked. */
export function clearAllFormFields(): void {
  setDoc.formFields((prev) =>
    prev.map((f) => ({ ...f, value: f.fieldType === 'checkbox' || f.fieldType === 'radio' ? false : '' }))
  );
  showToast(say('تم تفريغ جميع الحقول التفاعلية', 'All interactive form fields cleared'));
}

/** Puts a signature, stamp or picture on the page being read, selects it and goes to the edit tab. */
export function insertGraphic(
  type: 'signature' | 'stamp' | 'image',
  dataUrl: string,
  width = 0.3,
  height = 0.11
): void {
  const tab = activeTab();
  if (!tab) return;
  const annotation: PdfAnnotation = {
    id: `ann_${Date.now()}`,
    pageNumber: tab.currentPage,
    type,
    x: 0.5 - width / 2,
    y: type === 'signature' || type === 'stamp' ? 0.72 : 0.4,
    width,
    height,
    color: '#000000',
    opacity: 1,
    strokeWidth: 1,
    fontSize: 16,
    imageDataUrl: dataUrl,
    createdAt: Date.now(),
  };
  addAnnotation(annotation);
  setView.selectedAnnotationId(annotation.id);
  setUi.activeTool('select');
  setUi.activeTab('edit');
  showToast(
    say(
      type === 'signature'
        ? 'تم وضع التوقيع! اسحبه للمكان المناسب'
        : type === 'stamp'
        ? 'تم وضع الختم! اسحبه للمكان المناسب'
        : 'تم إدراج الصورة! اسحبها أو كبرها كما تريد',
      'Added to page! Drag or resize as needed'
    )
  );
}

/** Reads a picture file the user chose and places it on the current page. */
export function insertImageFile(file: File): void {
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result === 'string') insertGraphic('image', reader.result, 0.32, 0.2);
  };
  reader.readAsDataURL(file);
}
