import { useFontsReady } from '../hooks/useFontsReady';
import {
  FIELD_LINE_HEIGHT,
  fitFieldText,
  layoutTextBox,
  measureOnCanvas,
  NOTE_HEADER,
  shownFieldText,
  takesLines,
  uprightSize,
} from '../services/markLayout';
import { MarkLines } from './MarkLines';
import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  ChevronLeft,
  ChevronRight,
  X,
  Play,
  Pause,
  CircleDot,
  PenTool,
  Trash2,
  Maximize2,
  Minimize2,
  Grid,
  MonitorOff,
  ZoomIn,
  ZoomOut,
  MessageSquare,
} from 'lucide-react';
import {
  AppLanguage,
  NormalizedPoint,
  PageNumberSettings,
  PdfAnnotation,
  PdfFormField,
  WatermarkSettings,
} from '../types/pdf';
import { getPlatform } from '../platform';
import { renderPageToCanvas } from '../services/pdfEngine';
import { shortcutKey } from '../services/shortcuts';
import { isFullscreen as isFullscreenNow, setFullscreen } from '../services/fullscreen';
import { computeArrowGeometry, getArrowEndpoints } from '../services/annotationGeometry';
import { LazyThumbFrame } from './LazyThumbFrame';
import { PageThumb, ThumbEdits } from './PageThumb';
import { getTranslations } from '../i18n/translations';
import { scrollSideways } from '../services/scrollSideways';
import { pageNumberDir, pageNumberText } from '../services/pageNumberText';
import { WATERMARK_TURN, watermarkSize } from '../services/fitText';

/** What a row of controls can ask of the running slideshow. */
export interface SlideShowControls {
  currentPage: number;
  totalPages: number;
  /** False a moment after the last touch: the controls fade out. */
  shown: boolean;
  previous: () => void;
  next: () => void;
  close: () => void;
  tool: 'none' | 'laser' | 'pen';
  setTool: (tool: 'none' | 'laser' | 'pen') => void;
  canClearPen: boolean;
  clearPen: () => void;
  playing: boolean;
  togglePlaying: () => void;
  secondsPerSlide: number;
  setSecondsPerSlide: (seconds: number) => void;
  zoomBy: (step: number) => void;
  fit: () => void;
  blackOut: () => void;
  elapsed: string;
  pagesShown: boolean;
  togglePages: () => void;
}

interface PresentationModeModalProps {
  /** A row of controls for fingers, in place of the desktop's. With it, fingers also hold the laser and the pen. */
  dock?: (controls: SlideShowControls) => React.ReactNode;
  isOpen: boolean;
  onClose: () => void;
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  currentPage: number;
  totalPages: number;
  onChangePage: (page: number) => void;
  annotations: PdfAnnotation[];
  formFields: PdfFormField[];
  watermark?: WatermarkSettings;
  pageNumbers?: PageNumberSettings;
  thumbnails: string[];
  requestThumbnail?: (pageNumber: number) => void;
  cancelThumbnail?: (pageNumber: number) => void;
  lang: AppLanguage;
}

export const PresentationModeModal: React.FC<PresentationModeModalProps> = ({
  isOpen,
  onClose,
  pdfDoc,
  currentPage,
  totalPages,
  onChangePage,
  annotations,
  formFields,
  watermark,
  pageNumbers,
  thumbnails,
  requestThumbnail,
  cancelThumbnail,
  lang,
  dock,
}) => {
  const t = getTranslations(lang);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const enteredFullscreenRef = useRef<boolean>(false);
  const staysWithoutFullscreenRef = useRef<boolean>(false);

  const [slideSize, setSlideSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 680,
  });
  const [slideScale, setSlideScale] = useState<number>(1.2);
  /** The page's size in points: typed text is laid out in it, as in the file. */
  const [pagePoints, setPagePoints] = useState<{ width: number; height: number }>({
    width: 595,
    height: 842,
  });
  const fontsReady = useFontsReady();
  const [zoomOffset, setZoomOffset] = useState<number>(0);

  // Presenter Tools
  const [interactionTool, setInteractionTool] = useState<'none' | 'laser' | 'pen'>(dock ? 'none' : 'laser');
  const [laserPos, setLaserPos] = useState<{ x: number; y: number } | null>(null);
  const [laserTrail, setLaserTrail] = useState<Array<{ x: number; y: number; id: number }>>([]);
  const [tempStrokes, setTempStrokes] = useState<Record<number, NormalizedPoint[][]>>({});
  const [activeStroke, setActiveStroke] = useState<NormalizedPoint[]>([]);

  // Auto-play & Blackout & Filmstrip
  const [isAutoPlaying, setIsAutoPlaying] = useState<boolean>(false);
  const [autoPlayIntervalSec, setAutoPlayIntervalSec] = useState<number>(8);
  const [isBlackScreen, setIsBlackScreen] = useState<boolean>(false);
  const [showFilmstrip, setShowFilmstrip] = useState<boolean>(false);
  const [showControls, setShowControls] = useState<boolean>(true);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  const hideControlsTimerRef = useRef<number | null>(null);

  const goNextSlide = useCallback(() => {
    if (currentPage < totalPages) {
      onChangePage(currentPage + 1);
    } else if (isAutoPlaying) {
      onChangePage(1);
    }
  }, [currentPage, totalPages, onChangePage, isAutoPlaying]);

  const goPrevSlide = useCallback(() => {
    if (currentPage > 1) {
      onChangePage(currentPage - 1);
    }
  }, [currentPage, onChangePage]);

  // Begun anew before the first slide is painted: done later, it would undo a key pressed at once.
  useLayoutEffect(() => {
    if (!isOpen) return;
    setElapsedSeconds(0);
    setZoomOffset(0);
    setIsBlackScreen(false);
  }, [isOpen]);

  // Fill the screen when opened (only if the user wasn't already in fullscreen).
  useEffect(() => {
    if (!isOpen) return;
    const wasAlreadyFullscreen = isFullscreenNow();
    enteredFullscreenRef.current = !wasAlreadyFullscreen;
    if (!wasAlreadyFullscreen) {
      setFullscreen(true).catch(() => {
        enteredFullscreenRef.current = false;
      });
    }

    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);

    return () => {
      window.clearInterval(timer);
      if (enteredFullscreenRef.current) setFullscreen(false).catch(() => {});
      enteredFullscreenRef.current = false;
    };
  }, [isOpen]);

  const toggleFullscreen = useCallback(() => {
    const isFull = isFullscreenNow();
    if (isFull) staysWithoutFullscreenRef.current = true;
    setFullscreen(!isFull).catch(() => {});
  }, []);

  // In fullscreen the browser takes the Escape key for itself and only leaves fullscreen. The user meant to leave the
  // slideshow, so one press does both.
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  useEffect(() => {
    if (!isOpen) return;
    const onFullscreenChange = () => {
      const isFull = isFullscreenNow();
      setIsFullscreen(isFull);
      if (!isFull && !staysWithoutFullscreenRef.current) onClose();
      staysWithoutFullscreenRef.current = false;
    };
    setIsFullscreen(isFullscreenNow());
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, [isOpen, onClose]);

  // Auto-advance timer when isAutoPlaying is enabled
  useEffect(() => {
    if (!isOpen || !isAutoPlaying) return;
    const id = window.setInterval(() => {
      goNextSlide();
    }, autoPlayIntervalSec * 1000);
    return () => window.clearInterval(id);
  }, [isOpen, isAutoPlaying, autoPlayIntervalSec, goNextSlide]);

  // Compute optimal slide scale to fit viewport height and width
  const updateSlideFit = useCallback(async () => {
    if (!isOpen || !pdfDoc) return;
    try {
      const page = await pdfDoc.getPage(currentPage);
      const vp = page.getViewport({ scale: 1 });
      const availW = window.innerWidth - 32;
      const availH = window.innerHeight - 28;
      const scaleW = availW / Math.max(1, vp.width);
      const scaleH = availH / Math.max(1, vp.height);
      const bestBaseScale = Math.min(scaleW, scaleH);
      const finalScale = Math.max(0.4, Math.min(3.2, bestBaseScale + zoomOffset));
      setPagePoints({ width: vp.width, height: vp.height });
      setSlideScale(finalScale);
    } catch {
      // ignore
    }
  }, [isOpen, pdfDoc, currentPage, zoomOffset]);

  useEffect(() => {
    updateSlideFit();
    window.addEventListener('resize', updateSlideFit);
    return () => window.removeEventListener('resize', updateSlideFit);
  }, [updateSlideFit]);

  // Render current PDF slide
  useEffect(() => {
    if (!isOpen || !pdfDoc || !canvasRef.current) return;
    let cancelled = false;
    renderPageToCanvas(pdfDoc, currentPage, canvasRef.current, slideScale)
      .then((dims) => {
        if (!cancelled) setSlideSize(dims);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, pdfDoc, currentPage, slideScale]);

  // Keyboard navigation in Presentation Mode
  // Before the slide is painted, so that a key pressed as soon as it is seen counts.
  useLayoutEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      const key = shortcutKey(e);
      if (key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (key === 'F11') {
        e.preventDefault();
        toggleFullscreen();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(key)) {
        // Nothing else of the app works here. "Print" or "reload" would act on the slideshow itself.
        if (getPlatform().desktop || key === 'F5' || /^[ops]$/.test(key)) e.preventDefault();
        return;
      }
      if (key === 'b' || key === '.') {
        e.preventDefault();
        setIsBlackScreen((prev) => !prev);
        return;
      }
      if (isBlackScreen) {
        setIsBlackScreen(false);
        return;
      }
      if (key === 'ArrowLeft' || key === 'PageDown' || key === ' ' || key === 'Enter') {
        e.preventDefault();
        if (lang === 'ar') goNextSlide();
        else if (key === 'ArrowLeft') goPrevSlide();
        else goNextSlide();
      } else if (key === 'ArrowRight' || key === 'PageUp' || key === 'Backspace') {
        e.preventDefault();
        if (lang === 'ar') goPrevSlide();
        else if (key === 'ArrowRight') goNextSlide();
        else goPrevSlide();
      } else if (key === 'Home') {
        e.preventDefault();
        onChangePage(1);
      } else if (key === 'End') {
        e.preventDefault();
        onChangePage(totalPages);
      } else if (key === 'l') {
        setInteractionTool((prev) => (prev === 'laser' ? 'none' : 'laser'));
      } else if (key === 'p') {
        setInteractionTool((prev) => (prev === 'pen' ? 'none' : 'pen'));
      }
    };

    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [
    isOpen,
    isBlackScreen,
    lang,
    goNextSlide,
    goPrevSlide,
    onChangePage,
    totalPages,
    onClose,
    toggleFullscreen,
  ]);

  const wakeControls = () => {
    setShowControls(true);
    if (hideControlsTimerRef.current) {
      window.clearTimeout(hideControlsTimerRef.current);
    }
    hideControlsTimerRef.current = window.setTimeout(() => {
      // Under fingers there is no pointer to move: the controls stay until the slides play by themselves.
      if (!showFilmstrip && (!dock || isAutoPlaying)) {
        setShowControls(false);
      }
    }, 3000);
  };

  if (!isOpen) return null;

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60)
      .toString()
      .padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const slideAnns = annotations.filter((a) => a.pageNumber === currentPage);
  const slideFields = formFields.filter((f) => f.pageNumber === currentPage);
  const pageTempStrokes = tempStrokes[currentPage] || [];

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'عرض الشرائح' : 'Slideshow'}
      onMouseMove={wakeControls}
      onPointerDown={wakeControls}
      className="fixed inset-0 z-[100] bg-[#070b14] text-white flex flex-col items-center justify-center overflow-hidden select-none"
    >
      {/* Top Progress Bar */}
      <div className="fixed top-0 inset-x-0 h-1 bg-slate-800 z-50">
        <div
          className="h-full bg-gradient-to-r from-blue-500 to-emerald-400 transition-all duration-300"
          style={{ width: `${(currentPage / Math.max(1, totalPages)) * 100}%` }}
        />
      </div>

      {/* Blackout Screen Overlay (Press B or click to resume) */}
      {isBlackScreen && (
        <div
          onClick={() => setIsBlackScreen(false)}
          className="fixed inset-0 z-[110] bg-black flex items-center justify-center cursor-pointer"
        >
          <span className="text-slate-700 text-xs font-bold">
            {dock
              ? lang === 'ar'
                ? 'المس للعودة إلى الشريحة'
                : 'Tap to return to the slide'
              : lang === 'ar'
                ? 'اضغط في أي مكان أو اضغط زر B للعودة للشريحة'
                : 'Click anywhere or press B to resume slide'}
          </span>
        </div>
      )}

      {/* Main Slide Stage */}
      <div
        // Under fingers the padding is in pixels: a large system font must not take the slide's room.
        className={`flex-1 w-full h-full flex items-center justify-center overflow-auto ${dock ? 'p-[8px]' : 'p-3'}`}
        {...(dock && { tabIndex: 0, role: 'region', 'aria-label': lang === 'ar' ? 'الشريحة' : 'Slide' })}
      >
        <div
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
            const ny = (e.clientY - rect.top) / Math.max(1, rect.height);

            if (interactionTool === 'laser') {
              setLaserPos({ x: nx * 100, y: ny * 100 });
              const ptId = Date.now() + Math.random();
              setLaserTrail((prev) => [...prev.slice(-14), { x: nx * 100, y: ny * 100, id: ptId }]);
            } else if (interactionTool === 'pen' && activeStroke.length > 0) {
              setActiveStroke((prev) => [...prev, { x: nx, y: ny }]);
            }
          }}
          onPointerLeave={() => {
            setLaserPos(null);
            setLaserTrail([]);
          }}
          onPointerDown={(e) => {
            if (dock && !showControls) return; // this touch only brings the controls back
            if (interactionTool === 'pen') {
              e.currentTarget.setPointerCapture(e.pointerId);
              const rect = e.currentTarget.getBoundingClientRect();
              setActiveStroke([
                {
                  x: (e.clientX - rect.left) / Math.max(1, rect.width),
                  y: (e.clientY - rect.top) / Math.max(1, rect.height),
                },
              ]);
            } else if (e.button === 0 && !(dock && interactionTool === 'laser')) {
              // A click goes to the next slide; at the side the text starts on, back to the previous one.
              const rect = e.currentTarget.getBoundingClientRect();
              const clickX = (e.clientX - rect.left) / Math.max(1, rect.width);
              const isBack = lang === 'ar' ? clickX > 0.65 : clickX < 0.35;
              if (isBack) goPrevSlide();
              else goNextSlide();
            }
          }}
          onPointerUp={() => {
            if (interactionTool === 'pen' && activeStroke.length > 1) {
              setTempStrokes((prev) => ({
                ...prev,
                [currentPage]: [...(prev[currentPage] || []), activeStroke],
              }));
            }
            setActiveStroke([]);
          }}
          style={{
            width: `${slideSize.width}px`,
            height: `${slideSize.height}px`,
          }}
          className={`namat-page relative bg-white shadow-[0_0_70px_rgba(0,0,0,0.85)] rounded-sm transition-all duration-200 shrink-0 ${
            interactionTool === 'laser'
              ? `cursor-none ${dock ? 'touch-none' : ''}`
              : interactionTool === 'pen'
                ? 'cursor-crosshair touch-none'
                : 'cursor-pointer'
          }`}
        >
          {/* Slide PDF Canvas */}
          <canvas ref={canvasRef} className="block w-full h-full pointer-events-none" />

          {/* Filled Form Fields Preview on Slide */}
          {slideFields.map((field) => {
            if (field.fieldType === 'checkbox' || field.fieldType === 'radio') {
              if (!field.value) return null;
              return (
                <div
                  key={field.id}
                  style={{
                    left: `${field.x * 100}%`,
                    top: `${field.y * 100}%`,
                    width: `${field.width * 100}%`,
                    height: `${field.height * 100}%`,
                  }}
                  className="pointer-events-none absolute flex items-center justify-center text-slate-950 font-black"
                >
                  {field.fieldType === 'checkbox' ? '✓' : '●'}
                </div>
              );
            }
            const val = shownFieldText(field);
            if (!val.trim() || !fontsReady) return null;
            const [boxWidth, boxHeight] = uprightSize(
              field,
              field.width * pagePoints.width,
              field.height * pagePoints.height
            );
            const fit = fitFieldText(field, val, boxWidth, boxHeight, measureOnCanvas);
            return (
              <div
                key={field.id}
                dir="auto"
                style={{
                  left: `${field.x * 100}%`,
                  top: `${field.y * 100}%`,
                  width: `${field.width * 100}%`,
                  height: `${field.height * 100}%`,
                  fontSize: `${fit.fontSize * slideScale}px`,
                  lineHeight: FIELD_LINE_HEIGHT,
                  paddingInline: `${4 * slideScale}px`,
                }}
                className={`pointer-events-none absolute flex text-slate-900 font-bold overflow-hidden ${
                  takesLines(field)
                    ? 'items-start whitespace-pre-wrap break-words'
                    : 'items-center whitespace-pre'
                }`}
              >
                {field.turn ? (
                  <span
                    className="absolute left-1/2 top-1/2 flex items-center overflow-hidden"
                    style={{
                      width: `${boxWidth * slideScale}px`,
                      height: `${boxHeight * slideScale}px`,
                      transform: `translate(-50%, -50%) rotate(${field.turn}deg)`,
                    }}
                  >
                    {val}
                  </span>
                ) : (
                  val
                )}
              </div>
            );
          })}

          {/* Watermark on Slide */}
          {watermark?.enabled && watermark.text.trim() && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
              <span
                className="font-extrabold whitespace-nowrap select-none"
                style={{
                  color: watermark.color,
                  opacity: watermark.opacity,
                  fontSize: `${watermarkSize(watermark, pagePoints.width, pagePoints.height) * slideScale}px`,
                  transform: watermark.diagonal ? `rotate(${WATERMARK_TURN}deg)` : 'none',
                }}
              >
                {watermark.text}
              </span>
            </div>
          )}

          {/* Page Number on Slide */}
          {pageNumbers?.enabled && (
            <div
              className={`pointer-events-none absolute px-6 py-1.5 text-slate-600 font-bold select-none ${
                pageNumbers.position === 'bottom-center'
                  ? 'bottom-1 inset-x-0 text-center'
                  : pageNumbers.position === 'bottom-right'
                    ? 'bottom-1 right-2 text-right'
                    : pageNumbers.position === 'bottom-left'
                      ? 'bottom-1 left-2 text-left'
                      : 'top-1 inset-x-0 text-center'
              }`}
              style={{ fontSize: `${Math.max(10, 12 * slideScale)}px` }}
            >
              <bdi dir={pageNumberDir(pageNumbers.format)}>
                {pageNumberText(pageNumbers.format, currentPage, totalPages)}
              </bdi>
            </div>
          )}

          {/* Saved Pen & Highlight Strokes on Slide */}
          <svg
            className="pointer-events-none absolute inset-0 w-full h-full"
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
          >
            {slideAnns
              .filter((a) => (a.type === 'pen' || a.type === 'highlight') && a.points && a.points.length > 1)
              .map((ann) => (
                <path
                  key={ann.id}
                  data-testid={`slide-ann-${ann.type}`}
                  d={ann
                    .points!.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x * 1000} ${p.y * 1000}`)
                    .join(' ')}
                  fill="none"
                  stroke={ann.color}
                  strokeWidth={(ann.strokeWidth || 4) * 1.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={ann.opacity}
                />
              ))}
          </svg>

          {/* Saved Arrows on Slide (exact point geometry) */}
          <svg
            className="pointer-events-none absolute inset-0 w-full h-full"
            viewBox={`0 0 ${Math.max(1, slideSize.width / slideScale)} ${Math.max(1, slideSize.height / slideScale)}`}
            preserveAspectRatio="none"
          >
            {slideAnns
              .filter((a) => a.type === 'arrow')
              .map((ann) => {
                const { start, end } = getArrowEndpoints(ann);
                const g = computeArrowGeometry(
                  start,
                  end,
                  Math.max(1, slideSize.width / slideScale),
                  Math.max(1, slideSize.height / slideScale),
                  ann.strokeWidth || 3
                );
                return (
                  <g key={ann.id} data-testid="slide-ann-arrow" opacity={ann.opacity}>
                    <line
                      x1={g.line.x1}
                      y1={g.line.y1}
                      x2={g.line.x2}
                      y2={g.line.y2}
                      stroke={ann.color}
                      strokeWidth={ann.strokeWidth || 3}
                      strokeLinecap="round"
                    />
                    <polygon points={g.head.map(([x, y]) => `${x},${y}`).join(' ')} fill={ann.color} />
                  </g>
                );
              })}
          </svg>

          {/* Saved Annotations on Slide */}
          {slideAnns.map((ann) => {
            const box =
              (ann.type === 'text' || ann.type === 'note') && fontsReady
                ? layoutTextBox(ann, pagePoints.width, pagePoints.height, measureOnCanvas)
                : null;
            return (
              <div
                key={ann.id}
                data-testid={`slide-ann-${ann.type}`}
                style={{
                  left: `${ann.x * 100}%`,
                  top: `${(box ? box.y / pagePoints.height : ann.y) * 100}%`,
                  width: `${ann.width * 100}%`,
                  height: `${(box ? box.height / pagePoints.height : ann.height) * 100}%`,
                }}
                className="pointer-events-none absolute"
              >
                {ann.type === 'whiteout' && (
                  <div
                    className="w-full h-full"
                    style={{ backgroundColor: ann.backgroundColor || '#ffffff' }}
                  />
                )}
                {ann.type === 'highlight' && !ann.markStyle && (!ann.points || ann.points.length <= 1) && (
                  <div
                    className="w-full h-full mix-blend-multiply rounded-sm"
                    style={{ backgroundColor: ann.color || '#facc15', opacity: ann.opacity ?? 0.38 }}
                  />
                )}
                {ann.type === 'highlight' && ann.markStyle && (
                  <div
                    className="absolute inset-x-0"
                    style={{
                      top: ann.markStyle === 'strikeout' ? '50%' : undefined,
                      bottom: ann.markStyle === 'underline' ? 0 : undefined,
                      height: Math.max(1.5, 1.4 * slideScale),
                      backgroundColor: ann.color || '#dc2626',
                    }}
                  />
                )}
                {ann.type === 'rect' && (
                  <div
                    className="w-full h-full rounded-sm"
                    style={{
                      border: `${Math.max(2, (ann.strokeWidth || 3) * slideScale)}px solid ${ann.color}`,
                      backgroundColor: ann.backgroundColor || 'transparent',
                    }}
                  />
                )}
                {ann.type === 'circle' && (
                  <div
                    className="w-full h-full rounded-full"
                    style={{
                      border: `${Math.max(2, (ann.strokeWidth || 3) * slideScale)}px solid ${ann.color}`,
                      backgroundColor: ann.backgroundColor || 'transparent',
                    }}
                  />
                )}
                {box && ann.type === 'text' && (
                  <div className="w-full h-full overflow-hidden">
                    <MarkLines box={box} scale={slideScale} color={ann.color || '#0f172a'} />
                  </div>
                )}
                {box && ann.type === 'note' && (
                  <div className="w-full h-full bg-yellow-200 outline outline-2 -outline-offset-2 outline-yellow-400 rounded-xl shadow-md flex flex-col overflow-hidden">
                    <div
                      className="bg-yellow-300 shrink-0 overflow-hidden px-2 flex items-center gap-1 text-yellow-900 font-extrabold"
                      style={{ height: `${NOTE_HEADER * slideScale}px`, fontSize: `${11 * slideScale}px` }}
                    >
                      <MessageSquare className="w-3 h-3 shrink-0" />
                      <span className="truncate">{ann.noteTitle || (lang === 'ar' ? 'ملاحظة' : 'Note')}</span>
                    </div>
                    <MarkLines box={box} scale={slideScale} color="#1e293b" />
                  </div>
                )}
                {(ann.type === 'signature' || ann.type === 'stamp' || ann.type === 'image') &&
                  ann.imageDataUrl && (
                    <img src={ann.imageDataUrl} alt="" className="w-full h-full object-contain" />
                  )}
              </div>
            );
          })}

          {/* Live Presentation Pen Strokes */}
          <svg
            className="pointer-events-none absolute inset-0 w-full h-full"
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
          >
            {pageTempStrokes.map((pts, idx) => (
              <path
                key={idx}
                d={pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x * 1000} ${p.y * 1000}`).join(' ')}
                fill="none"
                stroke="#ef4444"
                strokeWidth="5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
            {activeStroke.length > 1 && (
              <path
                d={activeStroke.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x * 1000} ${p.y * 1000}`).join(' ')}
                fill="none"
                stroke="#ef4444"
                strokeWidth="5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </svg>

          {/* Laser Pointer Glowing Dot & Trail */}
          {interactionTool === 'laser' &&
            laserTrail.map((pt, i) => (
              <span
                key={pt.id}
                style={{
                  left: `${pt.x}%`,
                  top: `${pt.y}%`,
                  opacity: ((i + 1) / laserTrail.length) * 0.45,
                }}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-red-500 blur-[1px]"
              />
            ))}
          {interactionTool === 'laser' && laserPos && (
            <span
              style={{
                left: `${laserPos.x}%`,
                top: `${laserPos.y}%`,
              }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-red-600 ring-4 ring-red-500/50 shadow-[0_0_18px_4px_rgba(239,68,68,0.95)]"
            />
          )}
        </div>
      </div>

      {/* Filmstrip Slide Picker Popup */}
      <ThumbEdits
        pdfDoc={pdfDoc}
        annotations={annotations}
        formFields={formFields}
        watermark={watermark}
        pageNumbers={pageNumbers}
      >
        {showFilmstrip && !dock && (
          <div
            onWheel={scrollSideways}
            className="fixed bottom-20 inset-x-4 max-w-4xl mx-auto bg-slate-900/95 backdrop-blur-md border border-slate-700 rounded-2xl p-3 z-50 flex items-center gap-2.5 overflow-x-auto shadow-2xl"
          >
            {thumbnails.map((thumb, idx) => {
              const pNum = idx + 1;
              const active = pNum === currentPage;
              return (
                <button
                  key={pNum}
                  aria-current={active ? 'page' : undefined}
                  type="button"
                  onClick={() => {
                    onChangePage(pNum);
                    setShowFilmstrip(false);
                  }}
                  className={`shrink-0 flex flex-col items-center p-1.5 rounded-xl border-2 transition ${
                    active
                      ? 'border-blue-500 bg-blue-500/20'
                      : 'border-transparent hover:border-slate-600 bg-slate-800/70'
                  }`}
                >
                  <LazyThumbFrame
                    pageNumber={pNum}
                    hasThumb={!!thumb}
                    requestThumbnail={requestThumbnail}
                    cancelThumbnail={cancelThumbnail}
                    className="w-20 h-28 bg-white rounded overflow-hidden flex items-center justify-center"
                  >
                    {thumb ? (
                      <PageThumb
                        pageNumber={pNum}
                        src={thumb}
                        alt={`${t.slideWord} ${pNum}`}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span className="text-slate-400 text-xs">{pNum}</span>
                    )}
                  </LazyThumbFrame>
                  <span className="text-[11px] font-extrabold mt-1">
                    {t.slideWord} {pNum}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </ThumbEdits>

      {dock?.({
        currentPage,
        totalPages,
        shown: showControls || showFilmstrip,
        previous: goPrevSlide,
        next: goNextSlide,
        close: onClose,
        tool: interactionTool,
        setTool: setInteractionTool,
        canClearPen: pageTempStrokes.length > 0,
        clearPen: () => setTempStrokes((prev) => ({ ...prev, [currentPage]: [] })),
        playing: isAutoPlaying,
        togglePlaying: () => setIsAutoPlaying((prev) => !prev),
        secondsPerSlide: autoPlayIntervalSec,
        setSecondsPerSlide: setAutoPlayIntervalSec,
        zoomBy: (step) => setZoomOffset((z) => Math.max(-0.5, Math.min(1.5, +(z + step).toFixed(2)))),
        fit: () => setZoomOffset(0),
        blackOut: () => setIsBlackScreen(true),
        elapsed: formatTimer(elapsedSeconds),
        pagesShown: showFilmstrip,
        togglePages: () => setShowFilmstrip((prev) => !prev),
      })}

      {/* Floating Presenter Control Dock */}
      {!dock && (
        <div
          onWheel={scrollSideways}
          data-testid="slideshow-controls"
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-slate-900/90 backdrop-blur-md border border-slate-700/80 shadow-2xl transition-opacity duration-300 max-w-[96vw] overflow-x-auto no-scrollbar md:w-max md:flex-wrap md:justify-center ${
            showControls || showFilmstrip ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Prev / Slide Counter / Next */}
          <div className="flex items-center gap-1 bg-slate-800 px-2 py-1 rounded-xl shrink-0">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={goPrevSlide}
              className="p-1.5 rounded-lg hover:bg-slate-700 disabled:opacity-30 transition"
              title={t.prevPage}
              aria-label={t.prevPage}
            >
              {lang === 'ar' ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setShowFilmstrip((prev) => !prev)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg hover:bg-slate-700 text-xs font-extrabold whitespace-nowrap transition"
            >
              <Grid className="w-3.5 h-3.5 text-blue-400" />
              <span>
                {t.slideWord} {currentPage} / {totalPages}
              </span>
            </button>

            <button
              type="button"
              disabled={currentPage >= totalPages && !isAutoPlaying}
              onClick={goNextSlide}
              className="p-1.5 rounded-lg hover:bg-slate-700 disabled:opacity-30 transition"
              title={t.nextPage}
              aria-label={t.nextPage}
            >
              {lang === 'ar' ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          </div>

          <div className="h-5 w-px bg-slate-700 shrink-0" />

          {/* Laser Pointer Toggle */}
          <button
            type="button"
            aria-pressed={interactionTool === 'laser'}
            onClick={() => setInteractionTool((prev) => (prev === 'laser' ? 'none' : 'laser'))}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition shrink-0 ${
              interactionTool === 'laser'
                ? 'bg-red-600 text-white shadow-sm'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            <CircleDot className="w-3.5 h-3.5" />
            <span>{t.laserPointer}</span>
          </button>

          {/* Live Slide Pen Toggle */}
          <button
            type="button"
            aria-pressed={interactionTool === 'pen'}
            onClick={() => setInteractionTool((prev) => (prev === 'pen' ? 'none' : 'pen'))}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition shrink-0 ${
              interactionTool === 'pen'
                ? 'bg-amber-500 text-slate-950 shadow-sm'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>{t.slidePen}</span>
          </button>

          {pageTempStrokes.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setTempStrokes((prev) => ({
                  ...prev,
                  [currentPage]: [],
                }))
              }
              className="flex items-center gap-1 px-2 py-1.5 rounded-xl bg-slate-800 hover:bg-red-600/30 text-red-400 text-xs font-bold whitespace-nowrap transition shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t.clearSlidePen}</span>
            </button>
          )}

          {/* Auto-Play Slideshow */}
          <div className="flex items-center gap-1 bg-slate-800 px-2 py-1 rounded-xl shrink-0">
            <button
              type="button"
              aria-pressed={isAutoPlaying}
              onClick={() => setIsAutoPlaying((prev) => !prev)}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-extrabold whitespace-nowrap transition ${
                isAutoPlaying ? 'bg-emerald-700 text-white' : 'hover:bg-slate-700 text-slate-300'
              }`}
            >
              {isAutoPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{t.autoPlaySlides}</span>
            </button>
            <select
              value={autoPlayIntervalSec}
              onChange={(e) => {
                setAutoPlayIntervalSec(Number(e.target.value));
                e.target.blur(); // the arrow keys go back to moving the slides
              }}
              title={lang === 'ar' ? 'مدة عرض الشريحة' : 'Time per slide'}
              aria-label={lang === 'ar' ? 'مدة عرض الشريحة' : 'Time per slide'}
              className="bg-slate-900 text-slate-200 text-[11px] font-bold px-1.5 py-0.5 rounded border border-slate-700 focus:outline-none"
            >
              {[5, 8, 15, 30].map((seconds) => (
                <option key={seconds} value={seconds}>
                  {lang === 'ar' ? `${seconds} ث` : `${seconds}s`}
                </option>
              ))}
            </select>
          </div>

          {/* Zoom in Slide */}
          <div className="flex items-center gap-0.5 bg-slate-800 p-1 rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => setZoomOffset((z) => Math.max(-0.5, +(z - 0.15).toFixed(2)))}
              className="p-1 rounded hover:bg-slate-700"
              title={lang === 'ar' ? 'تصغير' : 'Zoom out'}
              aria-label={lang === 'ar' ? 'تصغير' : 'Zoom out'}
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-pressed={zoomOffset === 0}
              onClick={() => setZoomOffset(0)}
              className="px-1.5 text-[11px] font-bold hover:text-blue-400"
              title={lang === 'ar' ? 'ملاءمة الشريحة' : 'Fit slide'}
            >
              {zoomOffset === 0 ? (lang === 'ar' ? 'ملاءمة' : 'Fit') : `${Math.round(slideScale * 100)}%`}
            </button>
            <button
              type="button"
              onClick={() => setZoomOffset((z) => Math.min(1.5, +(z + 0.15).toFixed(2)))}
              className="p-1 rounded hover:bg-slate-700"
              title={lang === 'ar' ? 'تكبير' : 'Zoom in'}
              aria-label={lang === 'ar' ? 'تكبير' : 'Zoom in'}
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Blackout Screen Button */}
          <button
            type="button"
            onClick={() => setIsBlackScreen(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold whitespace-nowrap transition shrink-0"
            title={t.blackScreen}
          >
            <MonitorOff className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{t.blackScreen}</span>
          </button>

          {/* Fullscreen Toggle */}
          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition shrink-0"
            title={t.toggleFullscreen}
            aria-label={t.toggleFullscreen}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          {/* Elapsed Timer */}
          <span className="px-2 py-1 rounded-lg bg-slate-950 text-emerald-400 font-mono text-xs font-bold shrink-0">
            {formatTimer(elapsedSeconds)}
          </span>

          {/* Exit Presentation */}
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold whitespace-nowrap transition shrink-0"
          >
            <X className="w-4 h-4" />
            <span>{t.exitSlideshow}</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default PresentationModeModal;
