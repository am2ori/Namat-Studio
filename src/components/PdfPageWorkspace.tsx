import React, { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { Trash2, Copy, Plus, Minus, Move, MessageSquare, Edit3 } from 'lucide-react';
import {
  AppLanguage,
  PageViewMode,
  PdfAnnotation,
  PdfFormField,
  SearchMatch,
  ToolType,
  WatermarkSettings,
  PageNumberSettings,
  NormalizedPoint,
} from '../types/pdf';
import { releasePageCanvas, renderPageToCanvas } from '../services/pdfEngine';
import {
  cutBoxWarning,
  cutFieldWarning,
  FIELD_LINE_HEIGHT,
  FIELD_TOP,
  fieldStartSize,
  fitFieldText,
  layoutTextBox,
  LINE_HEIGHT,
  measureOnCanvas,
  NOTE_HEADER,
  shownFieldText,
  uprightSize,
  type TextBoxLayout,
} from '../services/markLayout';
import { showToast } from '../state/uiStore';
import { useFontsReady } from '../hooks/useFontsReady';
import { MarkLines } from './MarkLines';
import {
  boundsOfPoints,
  computeArrowGeometry,
  getArrowEndpoints,
  moveAnnotationPatch,
  resizeAnnotationPatch,
} from '../services/annotationGeometry';
import { TextEditDialog } from './TextEditDialog';
import { PdfTextLayer } from './PdfTextLayer';
import { selectedText as pageSelection } from '../services/selectedText';
import { PdfLinkLayer } from './PdfLinkLayer';
import { pageNumberDir, pageNumberText } from '../services/pageNumberText';
import { WATERMARK_TURN, watermarkSize } from '../services/fitText';
import { TWO_PAGE_SCALE_FACTOR, typicalWidth, wideShare } from '../hooks/useViewport';
import { useKeepPlace, type Place, type ZoomPoint } from '../hooks/useKeepPlace';
import { settlePlace } from '../services/placeIn';
import { useLiveState } from '../hooks/useLiveState';

const EMPTY_ANNOTATIONS: PdfAnnotation[] = [];
// Loaded when a page first has a mark: the start of the app does not carry it.
const MarkButton = lazy(() => import('./MarkButton'));

/** Letters smaller than this are not read. */
const SMALLEST_HINT = 7;

/** How wide `text` is per pixel of letter size, in the fields' letters; 0 until they are there to measure with. */
function useHintWidth(text: string): number {
  const [wide, setWide] = useState(0);
  useEffect(() => {
    let current = true;
    const font = `700 100px ${getComputedStyle(document.body).fontFamily}`;
    // The face for these letters may not have been asked for yet: measured before it came, the words are narrower.
    void document.fonts
      .load(font, text)
      .catch(() => [])
      .then(() => {
        if (current) setWide(measureOnCanvas(text, font) / 100);
      });
    return () => {
      current = false;
    };
  }, [text]);
  return wide;
}

/** The size at which a text this wide per pixel stands whole on one line of the box, at most `largest`; else null. */
function sizeOfHint(wide: number, width: number, height: number, largest: number): number | null {
  if (wide <= 0) return null;
  // A little less than measured: a box rounds its width down.
  const size = Math.min(largest, (0.96 * width) / wide, height / FIELD_LINE_HEIGHT);
  return size >= SMALLEST_HINT ? size : null;
}
const EMPTY_FORM_FIELDS: PdfFormField[] = [];

export interface PageContextMenuPayload {
  clientX: number;
  clientY: number;
  pageNumber: number;
  normalizedPoint: NormalizedPoint;
  selectedText: string;
  selectionRects: Array<{ x: number; y: number; width: number; height: number }>;
}

/**
 * How the pages behave under fingers (the phone and tablet apps). Left out, everything is as on the desktop.
 */
export interface PageTouchOptions {
  /** Marks cannot be picked or moved, so that a finger scrolls over them (reading). */
  lockMarks: boolean;
  /** Opens the box in which the words of a text or note are written. */
  onEditText: (annotationId: string, text: string) => void;
  /** A mark was chosen by keyboard or screen reader, whatever tool is in hand. */
  onChooseMark: (annotationId: string) => void;
  /** What the person chose for the next mark of a tool: colour, width, size. */
  toolStyle: (tool: ToolType) => Partial<Pick<PdfAnnotation, 'color' | 'strokeWidth' | 'fontSize'>>;
}

interface PdfPageWorkspaceProps {
  touch?: PageTouchOptions;
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  currentPage: number;
  totalPages: number;
  pageViewMode: PageViewMode;
  scrollToPageSignal: { page: number; seq: number; left?: Place } | null;
  onPageVisibleInScroll: (pageNumber: number) => void;
  onJumpToPage: (page: number) => void;
  scale: number;
  /** Phones and tablets: every page's width in points, so that a page wider than most is drawn smaller. */
  pageWidths?: number[] | null;
  zoomAbout?: React.MutableRefObject<ZoomPoint | null>;
  nightPaperMode: boolean;
  activeTool: ToolType;
  onResetToolToSelect: () => void;
  annotations: PdfAnnotation[];
  formFields: PdfFormField[];
  highlightFormFields: boolean;
  isViewOnlyLocked: boolean;
  onUpdateFormField: (fieldId: string, value: string | boolean) => void;
  selectedAnnotationId: string | null;
  onSelectAnnotation: (id: string | null) => void;
  /** False where a mark cannot be chosen (the computer's reading view): then it is no stop for the keyboard. */
  canChooseMarks?: boolean;
  onAddAnnotation: (ann: PdfAnnotation) => void;
  onUpdateAnnotation: (id: string, patch: Partial<PdfAnnotation>) => void;
  onDeleteAnnotation: (id: string) => void;
  onDuplicateAnnotation: (id: string) => void;
  watermark: WatermarkSettings;
  pageNumbers: PageNumberSettings;
  defaultColor: string;
  searchQuery?: string;
  activeSearchMatch?: SearchMatch | null;
  onPageContextMenu?: (payload: PageContextMenuPayload) => void;
  lang: AppLanguage;
}

const QUICK_COLORS = ['#0f172a', '#2563eb', '#dc2626', '#16a34a', '#d97706', '#facc15'];

/** One arrow, drawn in page units (points) so the head keeps its shape at any angle. */
function ArrowShape({
  start,
  end,
  widthPt,
  heightPt,
  color,
  strokeWidth,
  opacity,
}: {
  start: NormalizedPoint;
  end: NormalizedPoint;
  widthPt: number;
  heightPt: number;
  color: string;
  strokeWidth: number;
  opacity?: number;
}) {
  const g = computeArrowGeometry(start, end, widthPt, heightPt, strokeWidth);
  return (
    <g opacity={opacity}>
      <line
        x1={g.line.x1}
        y1={g.line.y1}
        x2={g.line.x2}
        y2={g.line.y2}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <polygon points={g.head.map(([x, y]) => `${x},${y}`).join(' ')} fill={color} />
    </g>
  );
}

/** What a menu about a place on a page is told: the place, and the words that are selected there. */
export function pageMenuPayload(
  sheet: HTMLElement,
  pageNumber: number,
  clientX: number,
  clientY: number
): PageContextMenuPayload {
  const rect = sheet.getBoundingClientRect();
  const normalizedPoint: NormalizedPoint = {
    x: Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))),
    y: Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height))),
  };
  const sel = window.getSelection();
  const selectedText = (pageSelection.of(sel) || (sel?.toString() ?? '')).trim();
  const selectionRects: Array<{ x: number; y: number; width: number; height: number }> = [];
  if (selectedText && sel && sel.rangeCount > 0 && rect.width > 0 && rect.height > 0) {
    const range = sel.getRangeAt(0);
    for (const r of Array.from(range.getClientRects())) {
      if (r.width < 2 || r.height < 2) continue;
      const x = Math.max(0, Math.min(1, (r.left - rect.left) / rect.width));
      const y = Math.max(0, Math.min(1, (r.top - rect.top) / rect.height));
      const right = Math.max(0, Math.min(1, (r.right - rect.left) / rect.width));
      const bottom = Math.max(0, Math.min(1, (r.bottom - rect.top) / rect.height));
      if (right > x && bottom > y) {
        selectionRects.push({ x, y, width: right - x, height: bottom - y });
      }
    }
  }
  return { clientX, clientY, pageNumber, normalizedPoint, selectedText, selectionRects };
}

const TEXT = {
  ar: {
    defaultNoteTitle: 'ملاحظة هامة',
    fieldTitlePrefix: 'حقل:',
    fieldReadOnlyTitle: 'حقل للقراءة فقط',
    fieldClickToFill: 'اضغط لتعبئة هذا الحقل مباشرة',
    typeHerePlaceholder: 'اكتب هنا...',
    selectOptionPlaceholder: '-- اختر --',
    dragToMoveTitle: 'اسحب من هنا لتحريك العنصر',
    moveLabel: 'تحريك',
    textModalBtn: 'نافذة كتابة',
    changeColorTitle: 'تغيير اللون',
    increaseFontTitle: 'تكبير النص',
    decreaseFontTitle: 'تصغير النص',
    increaseSizeTitle: 'تكبير الحجم',
    decreaseSizeTitle: 'تصغير الحجم',
    duplicateTitle: 'تكرار العنصر',
    deleteTitle: 'حذف العنصر',
    directTextPlaceholder: 'اكتب النص مباشرة هنا...',
    noteHeader: 'ملاحظة',
    notePlaceholder: 'اكتب ملاحظتك هنا...',
    resizeHandleTitle: 'اسحب لتكبير أو تصغير الإطار',
  },
  en: {
    defaultNoteTitle: 'Important Note',
    fieldTitlePrefix: 'Field:',
    fieldReadOnlyTitle: 'Read-only field',
    fieldClickToFill: 'Click to fill this field directly',
    typeHerePlaceholder: 'Type here...',
    selectOptionPlaceholder: '-- Select --',
    dragToMoveTitle: 'Drag to move this item',
    moveLabel: 'Move',
    textModalBtn: 'Edit Box',
    changeColorTitle: 'Change Color',
    increaseFontTitle: 'Increase Font Size',
    decreaseFontTitle: 'Decrease Font Size',
    increaseSizeTitle: 'Increase Size',
    decreaseSizeTitle: 'Decrease Size',
    duplicateTitle: 'Duplicate Item',
    deleteTitle: 'Delete Item',
    directTextPlaceholder: 'Type text directly here...',
    noteHeader: 'Sticky Note',
    notePlaceholder: 'Write your note here...',
    resizeHandleTitle: 'Drag to resize box',
  },
};

interface SinglePageSheetProps {
  touch?: PageTouchOptions;
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  pageNumber: number;
  totalPages: number;
  isLazyContinuous: boolean;
  renderPriority: number;
  scale: number;
  nightPaperMode: boolean;
  activeTool: ToolType;
  onResetToolToSelect: () => void;
  pageAnnotations: PdfAnnotation[];
  pageFormFields: PdfFormField[];
  highlightFormFields: boolean;
  isViewOnlyLocked: boolean;
  onUpdateFormField: (fieldId: string, value: string | boolean) => void;
  selectedAnnotationId: string | null;
  onSelectAnnotation: (id: string | null) => void;
  /** False where a mark cannot be chosen (the computer's reading view): then it is no stop for the keyboard. */
  canChooseMarks?: boolean;
  onAddAnnotation: (ann: PdfAnnotation) => void;
  onUpdateAnnotation: (id: string, patch: Partial<PdfAnnotation>) => void;
  onDeleteAnnotation: (id: string) => void;
  onDuplicateAnnotation: (id: string) => void;
  onOpenTextModal: (annId: string, currentText: string) => void;
  watermark: WatermarkSettings;
  pageNumbers: PageNumberSettings;
  defaultColor: string;
  searchQuery?: string;
  activeSearchMatch?: SearchMatch | null;
  onJumpToPage: (page: number) => void;
  onPageContextMenu?: (payload: PageContextMenuPayload) => void;
  registerPageRef?: (pageNumber: number, el: HTMLDivElement | null) => void;
  lang: AppLanguage;
}

const SinglePageSheet = memo(function SinglePageSheet({
  pdfDoc,
  scrollContainerRef,
  pageNumber,
  totalPages,
  isLazyContinuous,
  renderPriority,
  scale,
  nightPaperMode,
  activeTool,
  onResetToolToSelect,
  pageAnnotations,
  pageFormFields,
  highlightFormFields,
  isViewOnlyLocked,
  onUpdateFormField,
  selectedAnnotationId,
  onSelectAnnotation,
  canChooseMarks = true,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onDuplicateAnnotation,
  onOpenTextModal,
  watermark,
  pageNumbers,
  defaultColor,
  searchQuery,
  activeSearchMatch,
  onJumpToPage,
  onPageContextMenu,
  registerPageRef,
  lang,
  touch: touchOptions,
}: SinglePageSheetProps) {
  // Only the phone apps have it: in the desktop's build everything that depends on it falls away.
  const touch = __MOBILE__ ? touchOptions : undefined;
  const tx = TEXT[lang];
  const hintWidth = useHintWidth(tx.typeHerePlaceholder);
  // An empty box stands as its hint is read: "auto" goes by what is typed, and would put an Arabic hint on the left.
  const emptyDir = lang === 'ar' ? 'rtl' : 'ltr';
  const sheetContainerRef = useRef<HTMLDivElement | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const renderPriorityRef = useRef<number>(renderPriority);
  renderPriorityRef.current = renderPriority;

  const [pageSize, setPageSize] = useState<{ width: number; height: number }>({
    width: Math.round(595 * scale),
    height: Math.round(842 * scale),
  });
  /** The page's own size in points, not rounded as `pageSize` is: the lines of text are worked out in it. */
  const [pagePoints, setPagePoints] = useState<{ width: number; height: number }>({
    width: 595,
    height: 842,
  });
  const fontsReady = useFontsReady();
  const [isNearViewport, setIsNearViewport] = useState<boolean>(!isLazyContinuous || pageNumber <= 2);
  const [isRendering, setIsRendering] = useState<boolean>(false);

  // Freehand / Drag creation state
  const [drawingPoints, setDrawingPoints, pointsNow] = useLiveState<NormalizedPoint[]>([]);
  const [dragCreateBox, setDragCreateBox, boxNow] = useLiveState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);

  // A mark chosen without a press keeps the focus: its text box must not take it.
  const [chosenByKey, setChosenByKey] = useState<string | null>(null);

  // Dragging or resizing an existing annotation
  const [interactionState, setInteractionState] = useState<{
    mode: 'move' | 'resize';
    annId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    origPoints?: NormalizedPoint[];
    origImage?: string;
  } | null>(null);

  // Update estimated size when scale changes even before canvas renders
  useEffect(() => {
    let active = true;
    pdfDoc
      .getPage(pageNumber)
      .then((p) => {
        if (!active) return;
        const vp = p.getViewport({ scale });
        setPagePoints({ width: vp.width / scale, height: vp.height / scale });
        setPageSize({
          width: Math.max(1, Math.floor(vp.width)),
          height: Math.max(1, Math.floor(vp.height)),
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pdfDoc, pageNumber, scale]);

  // Lazy viewport observer for continuous scroll mode
  useEffect(() => {
    if (!isLazyContinuous) {
      setIsNearViewport(true);
      return;
    }
    const el = sheetContainerRef.current;
    if (!el) return;

    // Windowed rendering: a page is drawn while it is within ~600px of the scroll container
    // (or is the active page / immediate neighbor) and its pixels are freed when it leaves.
    const obs = new IntersectionObserver(
      (entries) => {
        // Only the last entry reflects the current state of this single observed element.
        const last = entries[entries.length - 1];
        if (last) setIsNearViewport(last.isIntersecting);
      },
      { root: scrollContainerRef?.current ?? null, rootMargin: '600px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [isLazyContinuous, scrollContainerRef]);

  const shouldRender = !isLazyContinuous || isNearViewport || renderPriority <= 1;

  // Render the page while it is near the viewport; free its canvas when it is not.
  useEffect(() => {
    const canvas = pdfCanvasRef.current;
    if (!canvas) return;
    if (!shouldRender) {
      releasePageCanvas(canvas);
      setIsRendering(false);
      return;
    }
    const controller = new AbortController();
    const render = async () => {
      setIsRendering(true);
      try {
        const dims = await renderPageToCanvas(
          pdfDoc,
          pageNumber,
          canvas,
          scale,
          controller.signal,
          renderPriorityRef.current
        );
        if (!controller.signal.aborted) {
          setPageSize(dims);
        }
      } catch (err) {
        // A render that was abandoned (page scrolled away, document replaced) is not an error.
        if (!controller.signal.aborted) console.error('Error rendering PDF page:', err);
      } finally {
        if (!controller.signal.aborted) setIsRendering(false);
      }
    };
    render();
    return () => {
      controller.abort();
    };
  }, [pdfDoc, pageNumber, scale, shouldRender]);

  // Release the canvas when the page component goes away (tab closed, document reloaded).
  useEffect(() => {
    const canvas = pdfCanvasRef.current;
    return () => {
      if (canvas) releasePageCanvas(canvas);
    };
  }, []);

  // Handle global pointer move/up for moving or resizing annotations smoothly
  useEffect(() => {
    if (!interactionState) return;

    const handleGlobalMove = (e: PointerEvent) => {
      if (!overlayRef.current) return;
      const rect = overlayRef.current.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const rawPixelDx = e.clientX - interactionState.startClientX;
      const rawPixelDy = e.clientY - interactionState.startClientY;

      if (Math.hypot(rawPixelDx, rawPixelDy) < 4) return;

      const dx = rawPixelDx / rect.width;
      const dy = rawPixelDy / rect.height;

      const orig = {
        x: interactionState.origX,
        y: interactionState.origY,
        width: interactionState.origW,
        height: interactionState.origH,
        points: interactionState.origPoints,
        imageDataUrl: interactionState.origImage,
      };

      if (interactionState.mode === 'move') {
        const nextX = Math.max(0, Math.min(1 - interactionState.origW, interactionState.origX + dx));
        const nextY = Math.max(0, Math.min(1 - interactionState.origH, interactionState.origY + dy));
        onUpdateAnnotation(interactionState.annId, moveAnnotationPatch(orig, nextX, nextY));
      } else if (interactionState.mode === 'resize') {
        const nextW = Math.max(0.04, Math.min(1 - interactionState.origX, interactionState.origW + dx));
        const nextH = Math.max(0.03, Math.min(1 - interactionState.origY, interactionState.origH + dy));
        onUpdateAnnotation(interactionState.annId, resizeAnnotationPatch(orig, nextW, nextH));
      }
    };

    const handleGlobalUp = () => {
      setInteractionState(null);
    };

    window.addEventListener('pointermove', handleGlobalMove);
    window.addEventListener('pointerup', handleGlobalUp);
    window.addEventListener('pointercancel', handleGlobalUp);
    return () => {
      window.removeEventListener('pointermove', handleGlobalMove);
      window.removeEventListener('pointerup', handleGlobalUp);
      window.removeEventListener('pointercancel', handleGlobalUp);
    };
  }, [interactionState, onUpdateAnnotation]);

  const getNormalizedCoords = (e: React.PointerEvent<HTMLDivElement>): NormalizedPoint => {
    const rect = overlayRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const tapRef = useRef<{ x: number; y: number } | null>(null);

  const placeTextOrNote = (pt: NormalizedPoint) => {
    if (activeTool === 'text') {
      const w = 0.34;
      const h = 0.055;
      const newAnn: PdfAnnotation = {
        id: `ann_${Date.now()}`,
        pageNumber,
        type: 'text',
        x: Math.max(0.02, Math.min(1 - w - 0.02, pt.x - w / 2)),
        y: Math.max(0.02, Math.min(1 - h - 0.02, pt.y - h / 2)),
        width: w,
        height: h,
        color: defaultColor === '#facc15' ? '#0f172a' : defaultColor,
        backgroundColor: 'transparent',
        opacity: 1,
        strokeWidth: 2,
        fontSize: 16,
        text: '',
        createdAt: Date.now(),
        ...touch?.toolStyle(activeTool),
      };
      onAddAnnotation(newAnn);
      onSelectAnnotation(newAnn.id);
      onResetToolToSelect();
      if (touch) touch.onEditText(newAnn.id, '');
      else if (window.innerWidth < 640) {
        onOpenTextModal(newAnn.id, '');
      }
      return;
    }

    if (activeTool === 'note') {
      const w = 0.36;
      const h = 0.15;
      const newAnn: PdfAnnotation = {
        id: `ann_${Date.now()}`,
        pageNumber,
        type: 'note',
        x: Math.max(0.02, Math.min(1 - w - 0.02, pt.x - w / 2)),
        y: Math.max(0.02, Math.min(1 - h - 0.02, pt.y - h / 2)),
        width: w,
        height: h,
        color: '#854d0e',
        backgroundColor: '#fef08a',
        opacity: 0.98,
        strokeWidth: 2,
        fontSize: 14,
        noteTitle: tx.defaultNoteTitle,
        text: '',
        createdAt: Date.now(),
        ...touch?.toolStyle(activeTool),
      };
      onAddAnnotation(newAnn);
      onSelectAnnotation(newAnn.id);
      onResetToolToSelect();
      if (touch) touch.onEditText(newAnn.id, '');
      else if (window.innerWidth < 640) {
        onOpenTextModal(newAnn.id, '');
      }
      return;
    }
  };

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target !== overlayRef.current) return;

    if (activeTool === 'hand' || activeTool === 'select') {
      onSelectAnnotation(null);
      return;
    }

    const pt = getNormalizedCoords(e);

    if (activeTool === 'text' || activeTool === 'note') {
      // A finger that lands may be about to scroll: under touch, the text is placed when the finger is lifted.
      if (touch) tapRef.current = { x: e.clientX, y: e.clientY };
      else placeTextOrNote(pt);
      return;
    }

    if (activeTool === 'pen' || activeTool === 'highlight') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrawingPoints([pt]);
      return;
    }

    if (
      activeTool === 'whiteout' ||
      activeTool === 'rect' ||
      activeTool === 'circle' ||
      activeTool === 'arrow'
    ) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragCreateBox({
        startX: pt.x,
        startY: pt.y,
        curX: pt.x,
        curY: pt.y,
      });
    }
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = boxNow.current;
    if (pointsNow.current.length > 0) {
      setDrawingPoints([...pointsNow.current, getNormalizedCoords(e)]);
    } else if (box) {
      const pt = getNormalizedCoords(e);
      setDragCreateBox({ ...box, curX: pt.x, curY: pt.y });
    }
  };

  /** The system took the finger (it scrolls, or a second one landed): nothing is drawn. */
  const handleOverlayPointerCancel = () => {
    tapRef.current = null;
    setDrawingPoints([]);
    setDragCreateBox(null);
  };

  const handleOverlayPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const tap = __MOBILE__ ? tapRef.current : null;
    if (tap) {
      tapRef.current = null;
      if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 12) placeTextOrNote(getNormalizedCoords(e));
      return;
    }
    const points = pointsNow.current;
    const box = boxNow.current;
    if (points.length > 1 && (activeTool === 'pen' || activeTool === 'highlight')) {
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      const minX = Math.max(0, Math.min(...xs) - 0.01);
      const maxX = Math.min(1, Math.max(...xs) + 0.01);
      const minY = Math.max(0, Math.min(...ys) - 0.01);
      const maxY = Math.min(1, Math.max(...ys) + 0.01);

      const newAnn: PdfAnnotation = {
        id: `ann_${Date.now()}`,
        pageNumber,
        type: activeTool,
        x: minX,
        y: minY,
        width: Math.max(0.02, maxX - minX),
        height: Math.max(0.02, maxY - minY),
        color: activeTool === 'highlight' ? '#facc15' : defaultColor,
        opacity: activeTool === 'highlight' ? 0.38 : 1,
        strokeWidth: activeTool === 'highlight' ? 18 : 3.5,
        fontSize: 16,
        points,
        createdAt: Date.now(),
        ...touch?.toolStyle(activeTool),
      };
      onAddAnnotation(newAnn);
      onSelectAnnotation(newAnn.id);
      setDrawingPoints([]);
      onResetToolToSelect();
      return;
    }
    setDrawingPoints([]);

    if (box && activeTool === 'arrow') {
      // An arrow keeps the two points the user dragged between, so it can point in any direction.
      const dragged = Math.hypot(box.curX - box.startX, box.curY - box.startY);
      const start = { x: box.startX, y: box.startY };
      const end =
        dragged < 0.02
          ? { x: Math.min(1, start.x + 0.24), y: start.y } // a plain click: default left-to-right arrow
          : { x: box.curX, y: box.curY };
      const newArrow: PdfAnnotation = {
        id: `ann_${Date.now()}`,
        pageNumber,
        type: 'arrow',
        ...boundsOfPoints([start, end]),
        color: '#dc2626',
        backgroundColor: 'transparent',
        opacity: 1,
        strokeWidth: 3,
        fontSize: 16,
        points: [start, end],
        createdAt: Date.now(),
        ...touch?.toolStyle(activeTool),
      };
      onAddAnnotation(newArrow);
      onSelectAnnotation(newArrow.id);
      setDragCreateBox(null);
      onResetToolToSelect();
      return;
    }

    if (box) {
      const minX = Math.min(box.startX, box.curX);
      const minY = Math.min(box.startY, box.curY);
      const rawW = Math.abs(box.curX - box.startX);
      const rawH = Math.abs(box.curY - box.startY);

      const w = rawW < 0.02 ? 0.24 : rawW;
      const h = rawH < 0.015 ? (activeTool === 'whiteout' ? 0.045 : 0.1) : rawH;

      const newAnn: PdfAnnotation = {
        id: `ann_${Date.now()}`,
        pageNumber,
        type: activeTool as PdfAnnotation['type'],
        x: Math.min(1 - w, minX),
        y: Math.min(1 - h, minY),
        width: w,
        height: h,
        color: activeTool === 'whiteout' ? '#ffffff' : activeTool === 'arrow' ? '#dc2626' : defaultColor,
        backgroundColor: activeTool === 'whiteout' ? '#ffffff' : 'transparent',
        opacity: 1,
        strokeWidth: 3,
        fontSize: 16,
        createdAt: Date.now(),
        ...(activeTool === 'whiteout' ? {} : touch?.toolStyle(activeTool)),
      };
      onAddAnnotation(newAnn);
      onSelectAnnotation(newAnn.id);
      setDragCreateBox(null);
      onResetToolToSelect();
    }
  };

  // The boxes of typed text, as the writer will draw them. Worked out again when the fonts arrive.
  const boxes = useMemo(() => {
    const out = new Map<string, TextBoxLayout>();
    if (!fontsReady) return out;
    for (const a of pageAnnotations) {
      if (a.type !== 'text' && a.type !== 'note') continue;
      out.set(a.id, layoutTextBox(a, pagePoints.width, pagePoints.height, measureOnCanvas));
    }
    return out;
  }, [pageAnnotations, pagePoints, fontsReady]);

  // Said once when a text stops fitting on its page or in its field, so that nothing is cut without a word.
  const cutRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!fontsReady) return;
    const now = new Set<string>();
    let warning = '';
    for (const [id, box] of boxes) {
      if (!box.cut) continue;
      now.add(id);
      if (!cutRef.current.has(id)) warning = cutBoxWarning(pageNumber, lang);
    }
    for (const field of pageFormFields) {
      if (field.fieldType !== 'text' && field.fieldType !== 'select') continue;
      const text = shownFieldText(field);
      if (!text) continue;
      const { width, height } = pagePoints;
      const [boxWidth, boxHeight] = uprightSize(field, field.width * width, field.height * height);
      const fit = fitFieldText(field, text, boxWidth, boxHeight, measureOnCanvas);
      if (!fit.cut) continue;
      now.add(field.id);
      if (!cutRef.current.has(field.id)) warning = cutFieldWarning(pageNumber, lang);
    }
    cutRef.current = now;
    if (warning) showToast(warning, 'problem');
  }, [boxes, pageFormFields, pagePoints, fontsReady, pageNumber, lang]);

  const writingStyle = (color: string, box: TextBoxLayout | undefined): React.CSSProperties => ({
    color,
    fontSize: `${(box?.fontSize ?? 16) * scale}px`,
    lineHeight: LINE_HEIGHT,
    padding: `${(box?.padding ?? 4) * scale}px`,
  });

  const isDrawingMode =
    activeTool === 'pen' ||
    activeTool === 'highlight' ||
    activeTool === 'whiteout' ||
    activeTool === 'rect' ||
    activeTool === 'circle' ||
    activeTool === 'arrow';

  const getTouchAndCursorClass = () => {
    if (isDrawingMode || interactionState) {
      return 'touch-none cursor-crosshair';
    }
    if (activeTool === 'hand') {
      return 'touch-pan-x touch-pan-y cursor-grab active:cursor-grabbing';
    }
    if (activeTool === 'text' || activeTool === 'note') {
      return 'touch-pan-y cursor-text';
    }
    return 'touch-pan-x touch-pan-y cursor-default';
  };

  const canSelectText = activeTool === 'hand' || activeTool === 'select';

  const handleSheetContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onPageContextMenu) return;
    const sheet = sheetContainerRef.current;
    if (!sheet) return;
    e.preventDefault();
    onPageContextMenu(pageMenuPayload(sheet, pageNumber, e.clientX, e.clientY));
  };

  return (
    <div
      ref={(el) => {
        sheetContainerRef.current = el;
        registerPageRef?.(pageNumber, el);
      }}
      data-page-number={pageNumber}
      onPointerDown={(e) => {
        if (!canSelectText) return;
        // Pointer-downs that bubble up from an annotation must not clear its selection.
        if ((e.target as HTMLElement).closest('[data-annotation-id]')) return;
        onSelectAnnotation(null);
      }}
      onContextMenu={handleSheetContextMenu}
      // The edge is a ring, which takes no room: a border lay under the drawing and shifted what is placed on the page.
      className="namat-page relative bg-white shadow-xl sm:shadow-2xl rounded-sm transition-shadow duration-200 ring-1 ring-slate-300 dark:ring-slate-700 shrink-0"
      style={{
        width: `${pageSize.width}px`,
        height: `${pageSize.height}px`,
      }}
    >
      {/* Subtle Page Number Badge in Continuous / Two-page View */}
      {totalPages > 1 && !touch && (
        <div
          dir="ltr"
          className="pointer-events-none absolute top-2 right-2 z-20 px-2 py-0.5 rounded-md bg-slate-900/60 backdrop-blur-sm text-white text-[10px] font-extrabold tabular-nums"
        >
          {pageNumber} / {totalPages}
        </div>
      )}

      {/* Base PDF Canvas */}
      <canvas
        ref={pdfCanvasRef}
        // A drawing that waits to be made anew at another size must not stick out of its page meanwhile.
        className={`block max-w-full max-h-full pointer-events-none transition duration-200 ${
          nightPaperMode ? 'invert hue-rotate-180 contrast-95 brightness-95' : ''
        }`}
      />

      {/* Interactive Text Selection & Live Search Highlight Layer */}
      <PdfTextLayer
        pdfDoc={pdfDoc}
        pageNumber={pageNumber}
        scale={scale}
        isNearViewport={shouldRender}
        selectable={canSelectText}
        searchQuery={searchQuery}
        isActiveSearchPage={activeSearchMatch?.pageNumber === pageNumber}
        activeOccurrenceOnPage={activeSearchMatch?.occurrenceIndexInPage ?? 0}
      />

      {shouldRender && canSelectText && (
        <PdfLinkLayer pdfDoc={pdfDoc} pageNumber={pageNumber} onJumpToPage={onJumpToPage} lang={lang} />
      )}

      {/* Watermark Live Preview Layer */}
      {watermark.enabled && watermark.text.trim() && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
          <span
            className="font-extrabold whitespace-nowrap select-none"
            style={{
              color: watermark.color,
              opacity: watermark.opacity,
              fontSize: `${watermarkSize(watermark, pagePoints.width, pagePoints.height) * scale}px`,
              transform: watermark.diagonal ? `rotate(${WATERMARK_TURN}deg)` : 'none',
            }}
          >
            {watermark.text}
          </span>
        </div>
      )}

      {/* Page Number Live Preview Layer */}
      {pageNumbers.enabled && (
        <div
          className={`pointer-events-none absolute px-4 sm:px-6 py-1.5 text-slate-600 font-bold select-none ${
            pageNumbers.position === 'bottom-center'
              ? 'bottom-1 inset-x-0 text-center'
              : pageNumbers.position === 'bottom-right'
                ? 'bottom-1 right-2 text-right'
                : pageNumbers.position === 'bottom-left'
                  ? 'bottom-1 left-2 text-left'
                  : 'top-1 inset-x-0 text-center'
          }`}
          style={{ fontSize: `${Math.max(9, 12 * scale)}px` }}
        >
          <bdi dir={pageNumberDir(pageNumbers.format)}>
            {pageNumberText(pageNumbers.format, pageNumber, totalPages)}
          </bdi>
        </div>
      )}

      {/* SVG Layer for Freehand Pen & Highlighter Paths */}
      <svg
        className="pointer-events-none absolute inset-0 w-full h-full"
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
      >
        {pageAnnotations
          .filter((a) => (a.type === 'pen' || a.type === 'highlight') && a.points && a.points.length > 1)
          .map((ann) => {
            const pathData = ann
              .points!.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x * 1000} ${p.y * 1000}`)
              .join(' ');
            return (
              <path
                key={ann.id}
                d={pathData}
                fill="none"
                stroke={ann.color}
                strokeWidth={(ann.strokeWidth || 4) * 1.6}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={ann.opacity}
              />
            );
          })}

        {drawingPoints.length > 1 && (
          <path
            d={drawingPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x * 1000} ${p.y * 1000}`).join(' ')}
            fill="none"
            stroke={
              touch?.toolStyle(activeTool).color ?? (activeTool === 'highlight' ? '#facc15' : defaultColor)
            }
            strokeWidth={
              (touch?.toolStyle(activeTool).strokeWidth ?? (activeTool === 'highlight' ? 17.5 : 3.75)) * 1.6
            }
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={activeTool === 'highlight' ? 0.4 : 1}
          />
        )}
      </svg>

      {/* SVG Layer for Arrows: drawn in page units (points), the same geometry the PDF export uses */}
      <svg
        className="pointer-events-none absolute inset-0 w-full h-full"
        viewBox={`0 0 ${pageSize.width / scale} ${pageSize.height / scale}`}
        preserveAspectRatio="none"
      >
        {pageAnnotations
          .filter((a) => a.type === 'arrow')
          .map((ann) => {
            const { start, end } = getArrowEndpoints(ann);
            return (
              <ArrowShape
                key={ann.id}
                start={start}
                end={end}
                widthPt={pageSize.width / scale}
                heightPt={pageSize.height / scale}
                color={ann.color}
                strokeWidth={ann.strokeWidth || 3}
                opacity={ann.opacity}
              />
            );
          })}
        {dragCreateBox && activeTool === 'arrow' && (
          <ArrowShape
            start={{ x: dragCreateBox.startX, y: dragCreateBox.startY }}
            end={{ x: dragCreateBox.curX, y: dragCreateBox.curY }}
            widthPt={pageSize.width / scale}
            heightPt={pageSize.height / scale}
            color="#dc2626"
            strokeWidth={3}
            opacity={0.7}
          />
        )}
      </svg>

      {/* Interactive Overlay Layer */}
      <div
        ref={overlayRef}
        onPointerDown={handleOverlayPointerDown}
        onPointerMove={handleOverlayPointerMove}
        onPointerUp={handleOverlayPointerUp}
        onPointerCancel={__MOBILE__ ? handleOverlayPointerCancel : undefined}
        className={`absolute inset-0 ${canSelectText ? 'pointer-events-none' : ''} ${getTouchAndCursorClass()}`}
      >
        {/* ==================== NATIVE INTERACTIVE ACROFORM FIELDS LAYER ==================== */}
        {pageFormFields.map((field) => {
          const isDisabled = Boolean(field.readOnly || isViewOnlyLocked);
          // As the words of the field see its box: they may run along a turned page.
          const [pixelWidth, pixelHeight] = uprightSize(
            field,
            field.width * pageSize.width,
            field.height * pageSize.height
          );
          const turned: React.CSSProperties | undefined = field.turn
            ? {
                position: 'absolute',
                width: `${pixelWidth}px`,
                height: `${pixelHeight}px`,
                left: '50%',
                top: '50%',
                transform: `translate(-50%, -50%) rotate(${field.turn}deg)`,
              }
            : undefined;
          // The size of the letters in the file, at this zoom.
          const value = shownFieldText(field);
          const computedFontSize =
            scale *
            (value && fontsReady
              ? fitFieldText(field, value, pixelWidth / scale, pixelHeight / scale, measureOnCanvas).fontSize
              : fieldStartSize(field, pixelHeight / scale));
          // The border of the box takes one of the pixels of each side.
          const sidePadding = `${Math.max(0, 4 * scale - 1)}px`;
          // The hint of an empty box is there whole, in letters that fit one line of it, or not at all.
          const above = field.multiline ? Math.max(0, FIELD_TOP * scale - 1) : 0;
          const hintSize =
            !value && field.fieldType === 'text' && highlightFormFields && !isDisabled
              ? sizeOfHint(
                  hintWidth,
                  pixelWidth - 2 * Math.max(0, 4 * scale - 1) - 2,
                  pixelHeight - above - 2,
                  computedFontSize
                )
              : null;
          const hint = hintSize === null ? '' : tx.typeHerePlaceholder;

          const baseHighlightClasses = highlightFormFields
            ? 'bg-blue-500/[0.11] hover:bg-blue-500/[0.18] focus:bg-white/95 border border-blue-600/45 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/35'
            : 'bg-transparent hover:bg-blue-500/[0.06] focus:bg-white/90 border border-transparent focus:border-blue-600';

          const alignClass =
            field.textAlignment === 'center'
              ? 'text-center'
              : field.textAlignment === 'left'
                ? 'text-left'
                : field.textAlignment === 'right'
                  ? 'text-right'
                  : '';

          return (
            <div
              key={field.id}
              onPointerDown={(e) => {
                if (!isDrawingMode) {
                  e.stopPropagation();
                }
              }}
              style={{
                left: `${field.x * 100}%`,
                top: `${field.y * 100}%`,
                width: `${field.width * 100}%`,
                height: `${field.height * 100}%`,
                pointerEvents: isDrawingMode ? 'none' : 'auto',
              }}
              className="absolute z-10 flex items-center justify-center"
              title={
                field.label
                  ? `${tx.fieldTitlePrefix} ${field.label}`
                  : isDisabled
                    ? tx.fieldReadOnlyTitle
                    : tx.fieldClickToFill
              }
            >
              <div className={turned ? 'flex items-center justify-center' : 'contents'} style={turned}>
                {field.fieldType === 'text' && field.multiline && (
                  <textarea
                    dir={field.value ? 'auto' : emptyDir}
                    value={String(field.value ?? '')}
                    readOnly={isDisabled}
                    maxLength={field.maxLen}
                    onChange={(e) => onUpdateFormField(field.id, e.target.value)}
                    placeholder={hint}
                    style={{
                      fontSize: `${hintSize ?? computedFontSize}px`,
                      lineHeight: FIELD_LINE_HEIGHT,
                      paddingInline: sidePadding,
                      paddingTop: `${Math.max(0, FIELD_TOP * scale - 1)}px`,
                    }}
                    className={`w-full h-full rounded-[2px] text-slate-900 font-bold resize-none focus:outline-none transition-colors select-text ${baseHighlightClasses} ${alignClass}`}
                  />
                )}

                {field.fieldType === 'text' && !field.multiline && (
                  <input
                    type="text"
                    dir={field.value ? 'auto' : emptyDir}
                    value={String(field.value ?? '')}
                    readOnly={isDisabled}
                    maxLength={field.maxLen}
                    onChange={(e) => onUpdateFormField(field.id, e.target.value)}
                    placeholder={hint}
                    style={{
                      fontSize: `${hintSize ?? computedFontSize}px`,
                      letterSpacing:
                        // One letter to a cell: for what is typed, not for the hint.
                        !hint && field.comb && field.maxLen && field.maxLen > 1
                          ? `${Math.max(1, pixelWidth / field.maxLen - computedFontSize * 0.62)}px`
                          : undefined,
                      paddingInline: sidePadding,
                    }}
                    className={`w-full h-full rounded-[2px] text-slate-900 font-bold focus:outline-none transition-colors select-text ${baseHighlightClasses} ${alignClass}`}
                  />
                )}

                {field.fieldType === 'checkbox' && (
                  <button
                    type="button"
                    disabled={isDisabled}
                    onClick={() => {
                      if (!isDisabled) {
                        onUpdateFormField(field.id, !field.value);
                      }
                    }}
                    className={`w-full h-full flex items-center justify-center rounded-[2px] transition ${
                      field.value
                        ? 'bg-blue-600/15 border border-blue-600 text-slate-950 font-black'
                        : baseHighlightClasses
                    } ${isDisabled ? 'cursor-default' : 'cursor-pointer'}`}
                    style={{
                      fontSize: `${Math.max(10, Math.min(pixelWidth, pixelHeight) * 0.82)}px`,
                      lineHeight: 1,
                    }}
                  >
                    {field.value ? '✓' : ''}
                  </button>
                )}

                {field.fieldType === 'radio' && (
                  <button
                    type="button"
                    disabled={isDisabled}
                    onClick={() => {
                      if (!isDisabled) {
                        onUpdateFormField(field.id, !field.value);
                      }
                    }}
                    className={`w-full h-full flex items-center justify-center rounded-full transition ${
                      field.value ? 'bg-blue-600/15 border border-blue-600' : baseHighlightClasses
                    } ${isDisabled ? 'cursor-default' : 'cursor-pointer'}`}
                  >
                    {field.value && (
                      <span
                        className="rounded-full bg-slate-900 block"
                        style={{
                          width: `${Math.max(5, Math.min(pixelWidth, pixelHeight) * 0.48)}px`,
                          height: `${Math.max(5, Math.min(pixelWidth, pixelHeight) * 0.48)}px`,
                        }}
                      />
                    )}
                  </button>
                )}

                {field.fieldType === 'select' && (
                  <select
                    dir="auto"
                    disabled={isDisabled}
                    multiple={field.multiple}
                    value={field.multiple ? String(field.value ?? '').split('\n') : String(field.value ?? '')}
                    onChange={(e) =>
                      onUpdateFormField(
                        field.id,
                        field.multiple
                          ? Array.from(e.target.selectedOptions, (o) => o.value).join('\n')
                          : e.target.value
                      )
                    }
                    style={{
                      fontSize: `${computedFontSize}px`,
                    }}
                    className={`w-full h-full px-1 rounded-[2px] text-slate-900 font-bold focus:outline-none transition-colors cursor-pointer ${baseHighlightClasses}`}
                  >
                    {!field.multiple && <option value="">{tx.selectOptionPlaceholder}</option>}
                    {(field.options || []).map((opt, idx) => (
                      <option key={`${opt.exportValue}_${idx}`} value={opt.exportValue}>
                        {opt.displayValue || opt.exportValue}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          );
        })}

        {/* Drag-to-Create Preview Box */}
        {dragCreateBox && activeTool !== 'arrow' && (
          <div
            className="pointer-events-none absolute border-2 border-dashed border-blue-600 bg-blue-500/10"
            style={{
              left: `${Math.min(dragCreateBox.startX, dragCreateBox.curX) * 100}%`,
              top: `${Math.min(dragCreateBox.startY, dragCreateBox.curY) * 100}%`,
              width: `${Math.abs(dragCreateBox.curX - dragCreateBox.startX) * 100}%`,
              height: `${Math.abs(dragCreateBox.curY - dragCreateBox.startY) * 100}%`,
            }}
          />
        )}

        {/* Rendered Custom Interactive Annotations */}
        {pageAnnotations.map((ann) => {
          const isSelected = selectedAnnotationId === ann.id;
          // A text box or note is as tall as its text asks, and moves up at the lower edge: shown, not stored.
          const box = boxes.get(ann.id);
          const shownY = box ? box.y / (pageSize.height / scale) : ann.y;
          const shownHeight = box ? box.height / (pageSize.height / scale) : ann.height;
          const placeToolbarBelow = ann.y < 0.12;
          const alignToolbarLeft = ann.x < 0.35;
          const operable = canChooseMarks && !isViewOnlyLocked && !touch?.lockMarks;

          return (
            <div
              key={ann.id}
              onPointerDown={(e) => {
                e.stopPropagation();
                setChosenByKey(null);
                onSelectAnnotation(ann.id);
                if (!touch && (ann.type === 'text' || ann.type === 'note') && isSelected) {
                  return;
                }
                setInteractionState({
                  mode: 'move',
                  annId: ann.id,
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  origX: ann.x,
                  origY: shownY,
                  origW: ann.width,
                  origH: shownHeight,
                  origPoints: ann.points,
                });
              }}
              style={{
                left: `${ann.x * 100}%`,
                top: `${shownY * 100}%`,
                width: `${ann.width * 100}%`,
                height: `${shownHeight * 100}%`,
                pointerEvents: isDrawingMode || touch?.lockMarks ? 'none' : 'auto',
              }}
              data-annotation-id={ann.id}
              // On phones the bar of the chosen mark stands elsewhere; a screen reader finds it here.
              aria-owns={touch && isSelected ? 'mark-bar' : undefined}
              className={`group absolute touch-none transition-shadow ${
                isSelected
                  ? 'ring-2 ring-blue-600 shadow-lg z-30'
                  : 'hover:ring-2 hover:ring-blue-400/70 z-20'
              } ${ann.type === 'text' && isSelected ? 'cursor-text' : 'cursor-move'}`}
            >
              <Suspense fallback={null}>
                <MarkButton
                  operable={operable}
                  mark={ann}
                  lang={lang}
                  chosen={isSelected}
                  onChoose={(byKey) => {
                    setChosenByKey(byKey ? ann.id : null);
                    if (touch) touch.onChooseMark(ann.id);
                    else onSelectAnnotation(ann.id);
                  }}
                  onRelease={() => {
                    setChosenByKey(null);
                    onSelectAnnotation(null);
                  }}
                  onMove={(dx, dy) => {
                    const x = Math.max(0, Math.min(1 - ann.width, ann.x + dx));
                    const y = Math.max(0, Math.min(1 - shownHeight, shownY + dy));
                    const shown = { ...ann, y: shownY, height: shownHeight };
                    onUpdateAnnotation(ann.id, moveAnnotationPatch(shown, x, y));
                  }}
                  onDelete={() => onDeleteAnnotation(ann.id)}
                />
              </Suspense>
              {/* Floating Quick-Control Bar */}
              {isSelected && !touch && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`absolute ${placeToolbarBelow ? '-bottom-12' : '-top-12'} ${
                    alignToolbarLeft ? 'left-0' : 'right-0'
                  } flex items-center gap-1 bg-slate-900/95 backdrop-blur text-white px-2 py-1.5 rounded-xl shadow-2xl whitespace-nowrap z-50 border border-slate-700`}
                >
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setInteractionState({
                        mode: 'move',
                        annId: ann.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: ann.x,
                        origY: shownY,
                        origW: ann.width,
                        origH: shownHeight,
                        origPoints: ann.points,
                      });
                    }}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-[11px] font-bold text-slate-200 cursor-move touch-none"
                    title={tx.dragToMoveTitle}
                  >
                    <Move className="w-3 h-3" />
                    <span>{tx.moveLabel}</span>
                  </div>

                  {(ann.type === 'text' || ann.type === 'note') && (
                    <button
                      type="button"
                      onClick={() => onOpenTextModal(ann.id, ann.text || '')}
                      className="flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-[11px] font-extrabold text-white ms-1"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>{tx.textModalBtn}</span>
                    </button>
                  )}

                  {(ann.type === 'text' ||
                    ann.type === 'rect' ||
                    ann.type === 'circle' ||
                    ann.type === 'arrow' ||
                    ann.type === 'pen' ||
                    ann.type === 'highlight') && (
                    <div className="flex items-center gap-1 ps-1.5 border-s border-slate-700">
                      {QUICK_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => onUpdateAnnotation(ann.id, { color: c })}
                          className={`w-4 h-4 rounded-full border ${
                            ann.color === c ? 'border-white scale-125' : 'border-transparent'
                          }`}
                          style={{ backgroundColor: c }}
                          title={tx.changeColorTitle}
                          aria-pressed={ann.color === c}
                        />
                      ))}
                    </div>
                  )}

                  {ann.type === 'text' || ann.type === 'note' ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateAnnotation(ann.id, {
                            fontSize: Math.min(52, (ann.fontSize || 16) + 2),
                          })
                        }
                        className="p-1.5 hover:bg-slate-700 rounded-lg text-xs font-bold flex items-center"
                        title={tx.increaseFontTitle}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateAnnotation(ann.id, {
                            fontSize: Math.max(10, (ann.fontSize || 16) - 2),
                          })
                        }
                        className="p-1.5 hover:bg-slate-700 rounded-lg text-xs font-bold flex items-center"
                        title={tx.decreaseFontTitle}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateAnnotation(
                            ann.id,
                            resizeAnnotationPatch(
                              ann,
                              Math.min(0.95, ann.width * 1.15),
                              Math.min(0.95, ann.height * 1.15)
                            )
                          )
                        }
                        className="p-1.5 hover:bg-slate-700 rounded-lg text-xs font-bold flex items-center"
                        title={tx.increaseSizeTitle}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateAnnotation(
                            ann.id,
                            resizeAnnotationPatch(
                              ann,
                              Math.max(0.05, ann.width * 0.85),
                              Math.max(0.04, ann.height * 0.85)
                            )
                          )
                        }
                        className="p-1.5 hover:bg-slate-700 rounded-lg text-xs font-bold flex items-center"
                        title={tx.decreaseSizeTitle}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => onDuplicateAnnotation(ann.id)}
                    className="p-1.5 hover:bg-slate-700 rounded-lg text-slate-200 hover:text-white"
                    title={tx.duplicateTitle}
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteAnnotation(ann.id)}
                    className="p-1.5 hover:bg-red-600 rounded-lg text-red-400 hover:text-white"
                    title={tx.deleteTitle}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Visual Content by Annotation Type */}
              {ann.type === 'whiteout' && (
                <div
                  className="w-full h-full shadow-inner"
                  style={{ backgroundColor: ann.backgroundColor || '#ffffff' }}
                />
              )}

              {ann.type === 'highlight' && !ann.markStyle && (!ann.points || ann.points.length <= 1) && (
                <div
                  className="w-full h-full mix-blend-multiply rounded-sm"
                  style={{
                    backgroundColor: ann.color || '#facc15',
                    opacity: ann.opacity ?? 0.38,
                  }}
                />
              )}
              {ann.type === 'highlight' && ann.markStyle && (
                <div
                  className="absolute inset-x-0"
                  style={{
                    top: ann.markStyle === 'strikeout' ? '50%' : undefined,
                    bottom: ann.markStyle === 'underline' ? 0 : undefined,
                    height: Math.max(1.5, 1.4 * scale),
                    backgroundColor: ann.color || '#dc2626',
                  }}
                />
              )}

              {ann.type === 'rect' && (
                <div
                  className="w-full h-full rounded-sm"
                  style={{
                    border: `${Math.max(2, (ann.strokeWidth || 3) * scale)}px solid ${ann.color}`,
                    backgroundColor: ann.backgroundColor || 'transparent',
                  }}
                />
              )}

              {ann.type === 'circle' && (
                <div
                  className="w-full h-full rounded-[50%]"
                  style={{
                    border: `${Math.max(2, (ann.strokeWidth || 3) * scale)}px solid ${ann.color}`,
                    backgroundColor: ann.backgroundColor || 'transparent',
                  }}
                />
              )}

              {ann.type === 'text' && (
                <div
                  onDoubleClick={() => onOpenTextModal(ann.id, ann.text || '')}
                  className="w-full h-full flex flex-col overflow-hidden"
                >
                  {isSelected && !touch ? (
                    <textarea
                      autoFocus={chosenByKey !== ann.id}
                      dir={ann.text ? 'auto' : emptyDir}
                      value={ann.text || ''}
                      onChange={(e) => onUpdateAnnotation(ann.id, { text: e.target.value })}
                      onPointerDown={(e) => e.stopPropagation()}
                      placeholder={tx.directTextPlaceholder}
                      className="w-full h-full overflow-hidden bg-white/85 focus:bg-white/95 font-bold resize-none focus:outline-none select-text"
                      style={writingStyle(ann.color || '#0f172a', box)}
                    />
                  ) : box && ann.text ? (
                    <MarkLines box={box} scale={scale} color={ann.color || '#0f172a'} />
                  ) : (
                    <div
                      dir="auto"
                      className="w-full h-full font-bold select-none"
                      style={writingStyle(ann.color || '#0f172a', box)}
                    >
                      {ann.text || tx.typeHerePlaceholder}
                    </div>
                  )}
                </div>
              )}

              {ann.type === 'note' && (
                <div
                  onDoubleClick={() => onOpenTextModal(ann.id, ann.text || '')}
                  // The frame is an outline: a border would take room from the lines.
                  className="w-full h-full bg-yellow-200 outline-2 -outline-offset-2 outline-yellow-400 outline rounded-xl shadow-md flex flex-col overflow-hidden"
                >
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelectAnnotation(ann.id);
                      setInteractionState({
                        mode: 'move',
                        annId: ann.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: ann.x,
                        origY: shownY,
                        origW: ann.width,
                        origH: shownHeight,
                        origPoints: ann.points,
                      });
                    }}
                    className="bg-yellow-300 shrink-0 overflow-hidden px-2 flex items-center justify-between text-yellow-900 font-extrabold cursor-move"
                    // As tall as in the file.
                    style={{ height: `${NOTE_HEADER * scale}px`, fontSize: `${11 * scale}px` }}
                  >
                    <span className="flex items-center gap-1 min-w-0">
                      <MessageSquare className="w-3 h-3 shrink-0" />
                      <span className="truncate">{ann.noteTitle || tx.noteHeader}</span>
                    </span>
                    <Move className="w-3 h-3 shrink-0 opacity-60" />
                  </div>
                  {isSelected && !touch ? (
                    <textarea
                      autoFocus={chosenByKey !== ann.id}
                      dir={ann.text ? 'auto' : emptyDir}
                      value={ann.text || ''}
                      onChange={(e) => onUpdateAnnotation(ann.id, { text: e.target.value })}
                      onPointerDown={(e) => e.stopPropagation()}
                      placeholder={tx.notePlaceholder}
                      className="flex-1 min-h-0 w-full overflow-hidden bg-yellow-100/90 font-bold resize-none focus:outline-none select-text"
                      style={writingStyle('#1e293b', box)}
                    />
                  ) : box && ann.text ? (
                    <MarkLines box={box} scale={scale} color="#1e293b" />
                  ) : (
                    <div
                      dir="auto"
                      className="flex-1 min-h-0 w-full font-bold overflow-hidden"
                      style={writingStyle('#1e293b', box)}
                    >
                      {ann.text || tx.notePlaceholder}
                    </div>
                  )}
                </div>
              )}

              {(ann.type === 'signature' || ann.type === 'stamp' || ann.type === 'image') &&
                ann.imageDataUrl && (
                  <img
                    src={ann.imageDataUrl}
                    alt={ann.type}
                    aria-hidden="true"
                    draggable={false}
                    className="w-full h-full object-contain pointer-events-none select-none"
                  />
                )}

              {isSelected && (
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setInteractionState({
                      mode: 'resize',
                      annId: ann.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origX: ann.x,
                      origY: shownY,
                      origW: ann.width,
                      origH: shownHeight,
                      origPoints: ann.points,
                      origImage: ann.imageDataUrl,
                    });
                  }}
                  className={
                    touch
                      ? // under fingers: 48 pixels to press, 20 to see
                        'absolute -bottom-6 -right-6 w-12 h-12 flex items-center justify-center z-40 touch-none'
                      : 'absolute -bottom-3 -right-3 w-7 h-7 rounded-full bg-blue-600 border-2 border-white shadow-lg flex items-center justify-center cursor-nwse-resize z-40 touch-none'
                  }
                  title={tx.resizeHandleTitle}
                >
                  <span
                    className={
                      touch
                        ? 'w-[20px] h-[20px] rounded-full bg-blue-600 border-2 border-white shadow'
                        : 'w-2 h-2 rounded-full bg-white'
                    }
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Loading indicator */}
      {isRendering && (
        <div className="pointer-events-none absolute top-2 left-2 px-2 py-0.5 rounded-md bg-slate-900/75 text-white text-[10px] font-bold">
          ...
        </div>
      )}
    </div>
  );
});

export const PdfPageWorkspace: React.FC<PdfPageWorkspaceProps> = ({
  pdfDoc,
  scrollContainerRef,
  currentPage,
  totalPages,
  pageViewMode,
  scrollToPageSignal,
  onPageVisibleInScroll,
  scale,
  pageWidths,
  zoomAbout,
  nightPaperMode,
  activeTool,
  onResetToolToSelect,
  annotations,
  formFields,
  highlightFormFields,
  isViewOnlyLocked,
  onUpdateFormField,
  selectedAnnotationId,
  onSelectAnnotation,
  canChooseMarks,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onDuplicateAnnotation,
  watermark,
  pageNumbers,
  defaultColor,
  searchQuery,
  activeSearchMatch,
  onJumpToPage,
  onPageContextMenu,
  lang,
  touch,
}) => {
  const pageRefsMap = useRef<Map<number, HTMLDivElement>>(new Map());
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const currentPageRef = useRef<number>(currentPage);
  currentPageRef.current = currentPage;

  const [editingText, setEditingText] = useState<{ annId: string; text: string } | null>(null);

  const registerPageRef = useCallback((pageNum: number, el: HTMLDivElement | null) => {
    if (el) {
      pageRefsMap.current.set(pageNum, el);
    } else {
      pageRefsMap.current.delete(pageNum);
    }
  }, []);

  const handleOpenTextModal = useCallback((annId: string, currentText: string) => {
    setEditingText({ annId, text: currentText });
  }, []);

  const annotationsByPage = useMemo(() => {
    const map = new Map<number, PdfAnnotation[]>();
    for (const ann of annotations) {
      let bucket = map.get(ann.pageNumber);
      if (!bucket) {
        bucket = [];
        map.set(ann.pageNumber, bucket);
      }
      bucket.push(ann);
    }
    return map;
  }, [annotations]);

  const formFieldsByPage = useMemo(() => {
    const map = new Map<number, PdfFormField[]>();
    for (const field of formFields) {
      let bucket = map.get(field.pageNumber);
      if (!bucket) {
        bucket = [];
        map.set(field.pageNumber, bucket);
      }
      bucket.push(field);
    }
    return map;
  }, [formFields]);

  // On phones and tablets the zoom is the pages' own: a pair fills the width, as one page does.
  const effectiveScale =
    !__MOBILE__ && pageViewMode === 'two-page'
      ? Math.max(0.32, +(scale * TWO_PAGE_SCALE_FACTOR).toFixed(2))
      : scale;
  const { column, jumpTo, isStill } = useKeepPlace(
    scrollContainerRef,
    pageRefsMap,
    effectiveScale,
    zoomAbout
  );

  // Scroll instantly to the target page when user clicks a thumbnail, next/prev, or page jump input. Back from another
  // way of showing the pages it is the page read there, not the one that somebody jumped to long ago.
  const shown = useRef({ signal: scrollToPageSignal, pageViewMode });
  const isFirstLook = useRef(true);
  useEffect(() => {
    const isNewSignal = scrollToPageSignal !== shown.current.signal || isFirstLook.current;
    const isOtherMode = pageViewMode !== shown.current.pageViewMode;
    // Back in a document that was left: to the same lines, page by page too.
    const left = scrollToPageSignal !== shown.current.signal ? scrollToPageSignal?.left : undefined;
    isFirstLook.current = false;
    shown.current = { signal: scrollToPageSignal, pageViewMode };
    const page = isNewSignal ? scrollToPageSignal?.page : isOtherMode ? currentPageRef.current : undefined;
    if (!page || (pageViewMode !== 'continuous' && !left)) return;
    isProgrammaticScrollRef.current = true;
    jumpTo(page, left);

    const t = window.setTimeout(() => {
      isProgrammaticScrollRef.current = false;
    }, 180);
    return () => {
      window.clearTimeout(t);
      isProgrammaticScrollRef.current = false;
    };
  }, [pageViewMode, scrollToPageSignal, jumpTo]);

  // Track the page crossing the vertical reading line via a passive rAF-throttled scroll listener
  useEffect(() => {
    if (pageViewMode !== 'continuous') return;
    const container = scrollContainerRef?.current ?? null;
    if (!container) return;

    let rafId = 0;

    const clearProgrammaticLock = () => {
      isProgrammaticScrollRef.current = false;
    };

    const updateActivePage = () => {
      rafId = 0;
      if (isProgrammaticScrollRef.current) return;
      settlePlace(container);

      const containerRect = container.getBoundingClientRect();
      if (!containerRect.height) return;
      // The page that was asked for stays the current one, as long as it can be seen.
      const current = isStill() && pageRefsMap.current.get(currentPageRef.current)?.getBoundingClientRect();
      if (current && current.bottom > containerRect.top && current.top < containerRect.bottom) return;

      const focusLine = containerRect.top + containerRect.height * 0.42;

      let bestPage: number | null = null;
      let bestDist = Infinity;

      pageRefsMap.current.forEach((el, pNum) => {
        const rect = el.getBoundingClientRect();
        if (rect.top <= focusLine && rect.bottom >= focusLine) {
          bestPage = pNum;
          bestDist = 0;
          return;
        }
        if (bestDist === 0) return;
        const dist = Math.min(Math.abs(rect.top - focusLine), Math.abs(rect.bottom - focusLine));
        if (dist < bestDist) {
          bestDist = dist;
          bestPage = pNum;
        }
      });

      if (bestPage !== null && bestPage !== currentPageRef.current) {
        onPageVisibleInScroll(bestPage);
      }
    };

    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(updateActivePage);
    };

    // Pages that change their size can push the current one out of sight without a scroll.
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onScroll);
    if (column.current) resized?.observe(column.current);
    container.addEventListener('scroll', onScroll, { passive: true });
    container.addEventListener('wheel', clearProgrammaticLock, { passive: true });
    container.addEventListener('touchstart', clearProgrammaticLock, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      resized?.disconnect();
      container.removeEventListener('scroll', onScroll);
      container.removeEventListener('wheel', clearProgrammaticLock);
      container.removeEventListener('touchstart', clearProgrammaticLock);
    };
  }, [pageViewMode, totalPages, scale, onPageVisibleInScroll, scrollContainerRef, isStill, column]);

  const typical =
    __MOBILE__ && pageViewMode === 'continuous' && pageWidths ? typicalWidth(pageWidths) : undefined;

  // Compute which pages to display based on pageViewMode
  let pagesToDisplay: number[] = [currentPage];
  if (pageViewMode === 'continuous') {
    pagesToDisplay = Array.from({ length: totalPages }, (_, idx) => idx + 1);
  } else if (pageViewMode === 'two-page') {
    const startPage = currentPage % 2 === 0 ? Math.max(1, currentPage - 1) : currentPage;
    pagesToDisplay = startPage + 1 <= totalPages ? [startPage, startPage + 1] : [startPage];
  }

  return (
    <div
      ref={column}
      className={`relative flex ${
        pageViewMode === 'continuous'
          ? 'flex-col items-center gap-5'
          : pageViewMode === 'two-page'
            ? 'flex-row flex-wrap items-start justify-center gap-4'
            : 'items-start justify-center'
      } [overflow-anchor:none] shrink-0 min-h-full py-4 px-2 sm:p-6 select-none`}
    >
      {pagesToDisplay.map((pNum) => (
        <SinglePageSheet
          key={pNum}
          pdfDoc={pdfDoc}
          scrollContainerRef={scrollContainerRef}
          pageNumber={pNum}
          totalPages={totalPages}
          isLazyContinuous={pageViewMode === 'continuous'}
          renderPriority={Math.abs(pNum - currentPage)}
          scale={__MOBILE__ ? effectiveScale * wideShare(pageWidths?.[pNum - 1], typical) : effectiveScale}
          nightPaperMode={nightPaperMode}
          activeTool={activeTool}
          onResetToolToSelect={onResetToolToSelect}
          pageAnnotations={annotationsByPage.get(pNum) ?? EMPTY_ANNOTATIONS}
          pageFormFields={formFieldsByPage.get(pNum) ?? EMPTY_FORM_FIELDS}
          highlightFormFields={highlightFormFields}
          isViewOnlyLocked={isViewOnlyLocked}
          onUpdateFormField={onUpdateFormField}
          selectedAnnotationId={selectedAnnotationId}
          onSelectAnnotation={onSelectAnnotation}
          canChooseMarks={canChooseMarks}
          onAddAnnotation={onAddAnnotation}
          onUpdateAnnotation={onUpdateAnnotation}
          onDeleteAnnotation={onDeleteAnnotation}
          onDuplicateAnnotation={onDuplicateAnnotation}
          onOpenTextModal={handleOpenTextModal}
          watermark={watermark}
          pageNumbers={pageNumbers}
          defaultColor={defaultColor}
          searchQuery={searchQuery}
          activeSearchMatch={activeSearchMatch}
          onJumpToPage={onJumpToPage}
          onPageContextMenu={onPageContextMenu}
          registerPageRef={registerPageRef}
          lang={lang}
          touch={touch}
        />
      ))}

      {editingText && (
        <TextEditDialog
          initialText={editingText.text}
          lang={lang}
          onClose={() => setEditingText(null)}
          onSave={(text) => {
            onUpdateAnnotation(editingText.annId, { text });
            setEditingText(null);
          }}
        />
      )}
    </div>
  );
};
