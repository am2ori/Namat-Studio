import React, { useRef, useState, useEffect } from 'react';
import { X, PenTool, Type, Upload, Trash2, Check, Sparkles } from 'lucide-react';
import { AppLanguage } from '../types/pdf';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface SignatureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectSignature: (dataUrl: string) => void;
  lang: AppLanguage;
}

const TEXT = {
  ar: {
    title: 'التوقيع الإلكتروني السريع',
    subtitle: 'ارسم توقيعك بإصبعك أو بالماوس ليوضع فوراً على الورقة',
    savedLabel: 'تواقيعك المحفوظة (اضغط لإدراجها فوراً):',
    deleteSaved: 'حذف التوقيع المحفوظ',
    tabDraw: 'رسم باليد',
    tabType: 'كتابة الاسم',
    tabUpload: 'رفع صورة',
    inkColor: 'لون الحبر:',
    colorBlue: 'أزرق',
    colorBlack: 'أسود',
    colorRed: 'أحمر',
    colorGreen: 'أخضر',
    drawPlaceholder: 'وقّع هنا بإصبعك على الشاشة أو بالماوس',
    clearBtn: 'مسح',
    confirmDrawBtn: 'اعتماد وإدراج التوقيع في الصفحة',
    typePlaceholder: 'اكتب اسمك هنا (مثال: م. عمر علي)...',
    typePreviewHint: 'معاينة التوقيع المكتوب ستظهر هنا',
    confirmTypeBtn: 'اعتماد وإدراج التوقيع المكتوب',
    uploadTitle: 'اضغط لاختيار صورة توقيعك أو ختمك من جهازك',
    uploadHint: 'يدعم صور PNG الشفافة أو JPG',
  },
  en: {
    title: 'Quick Electronic Signature',
    subtitle: 'Draw, type, or upload your signature to place it directly on the page',
    savedLabel: 'Saved Signatures (Click to insert immediately):',
    deleteSaved: 'Delete saved signature',
    tabDraw: 'Draw',
    tabType: 'Type Name',
    tabUpload: 'Upload Image',
    inkColor: 'Ink Color:',
    colorBlue: 'Blue',
    colorBlack: 'Black',
    colorRed: 'Red',
    colorGreen: 'Green',
    drawPlaceholder: 'Sign here using your mouse, stylus, or finger',
    clearBtn: 'Clear',
    confirmDrawBtn: 'Confirm & Insert Signature on Page',
    typePlaceholder: 'Type your name here (e.g., Umar Ali)...',
    typePreviewHint: 'Typed signature preview will appear here',
    confirmTypeBtn: 'Confirm & Insert Typed Signature',
    uploadTitle: 'Click to upload an image of your signature or stamp',
    uploadHint: 'Supports transparent PNG or JPG images',
  },
};

export const SignatureModal: React.FC<SignatureModalProps> = ({
  isOpen,
  onClose,
  onSelectSignature,
  lang,
}) => {
  const tx = TEXT[lang];
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, isOpen, onClose);
  const [mode, setMode] = useState<'draw' | 'type' | 'upload'>('draw');
  const [penColor, setPenColor] = useState<string>('#1d4ed8');
  const [typedName, setTypedName] = useState<string>('');
  const [savedSignatures, setSavedSignatures] = useState<string[]>(() => {
    try {
      const raw =
        localStorage.getItem('namat_saved_signatures') ?? localStorage.getItem('uts_pdf_saved_signatures');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const penColors = [
    { label: tx.colorBlue, value: '#1d4ed8' },
    { label: tx.colorBlack, value: '#0f172a' },
    { label: tx.colorRed, value: '#dc2626' },
    { label: tx.colorGreen, value: '#047857' },
  ];

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);

  useEffect(() => {
    if (isOpen && mode === 'draw') {
      setTimeout(() => initCanvas(), 30);
    }
  }, [isOpen, mode]);

  const initCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  if (!isOpen) return null;

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const pt = getCanvasPoint(e);

    ctx.strokeStyle = penColor;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    setIsDrawing(true);
    setHasDrawn(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const pt = getCanvasPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    setIsDrawing(false);
  };

  const saveAndUse = (dataUrl: string) => {
    try {
      const updated = [dataUrl, ...savedSignatures.filter((s) => s !== dataUrl)].slice(0, 4);
      setSavedSignatures(updated);
      localStorage.setItem('namat_saved_signatures', JSON.stringify(updated));
    } catch {
      // ignore storage quota errors
    }
    onSelectSignature(dataUrl);
    onClose();
  };

  const handleConfirmDraw = () => {
    if (!canvasRef.current || !hasDrawn) return;
    const dataUrl = canvasRef.current.toDataURL('image/png');
    saveAndUse(dataUrl);
  };

  const handleConfirmTyped = () => {
    if (!typedName.trim()) return;
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 220;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = penColor;
    ctx.font = 'italic 800 58px "Cairo", "Tajawal", cursive, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(typedName.trim(), canvas.width / 2, canvas.height / 2 - 10);

    ctx.strokeStyle = penColor;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(140, canvas.height / 2 + 42);
    ctx.quadraticCurveTo(canvas.width / 2, canvas.height / 2 + 62, 460, canvas.height / 2 + 34);
    ctx.stroke();

    saveAndUse(canvas.toDataURL('image/png'));
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        saveAndUse(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const deleteSavedSignature = (idx: number) => {
    const updated = savedSignatures.filter((_, i) => i !== idx);
    setSavedSignatures(updated);
    localStorage.setItem('namat_saved_signatures', JSON.stringify(updated));
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-0 sm:p-4"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="signature-modal-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] overflow-y-auto border border-slate-200 dark:border-slate-700 animate-in fade-in zoom-in-95 duration-150 focus:outline-none"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-3.5 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <PenTool className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="signature-modal-title"
                className="font-bold text-base sm:text-lg text-slate-900 dark:text-white"
              >
                {tx.title}
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">{tx.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            title={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 dark:hover:bg-slate-700 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {/* Saved Signatures Quick Pick */}
          {savedSignatures.length > 0 && (
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                {tx.savedLabel}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {savedSignatures.map((sig, i) => (
                  <div
                    key={i}
                    className="group relative flex items-center justify-center h-14 bg-slate-50 dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 hover:border-blue-500 rounded-xl p-2 cursor-pointer transition"
                    onClick={() => {
                      onSelectSignature(sig);
                      onClose();
                    }}
                  >
                    <img src={sig} alt="Saved signature" className="max-h-full max-w-full object-contain" />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteSavedSignature(i);
                      }}
                      className="absolute top-1 end-1 p-1 rounded-lg bg-red-100 text-red-600 hover:bg-red-200 transition"
                      title={tx.deleteSaved}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-slate-900 p-1.5 rounded-xl">
            <button
              type="button"
              aria-pressed={mode === 'draw'}
              onClick={() => setMode('draw')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs sm:text-sm font-bold transition ${
                mode === 'draw'
                  ? 'bg-white dark:bg-slate-800 text-blue-600 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <PenTool className="w-4 h-4 shrink-0" />
              <span>{tx.tabDraw}</span>
            </button>
            <button
              type="button"
              aria-pressed={mode === 'type'}
              onClick={() => setMode('type')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs sm:text-sm font-bold transition ${
                mode === 'type'
                  ? 'bg-white dark:bg-slate-800 text-blue-600 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Type className="w-4 h-4 shrink-0" />
              <span>{tx.tabType}</span>
            </button>
            <button
              type="button"
              aria-pressed={mode === 'upload'}
              onClick={() => setMode('upload')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs sm:text-sm font-bold transition ${
                mode === 'upload'
                  ? 'bg-white dark:bg-slate-800 text-blue-600 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Upload className="w-4 h-4 shrink-0" />
              <span>{tx.tabUpload}</span>
            </button>
          </div>

          {/* Color Picker */}
          {mode !== 'upload' && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-900/50 px-3 py-2 rounded-xl">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">{tx.inkColor}</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {penColors.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    aria-pressed={penColor === c.value}
                    onClick={() => setPenColor(c.value)}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                      penColor === c.value
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                        : 'border-transparent text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: c.value }} />
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Mode Body */}
          {mode === 'draw' && (
            <div className="space-y-3">
              <div className="relative border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-2xl bg-white overflow-hidden">
                <canvas
                  ref={canvasRef}
                  width={600}
                  height={220}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="w-full h-40 sm:h-44 touch-none cursor-crosshair"
                />
                {!hasDrawn && (
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-400 p-4 text-center">
                    <PenTool className="w-6 h-6 mb-1 opacity-50" />
                    <span className="text-xs sm:text-sm font-medium">{tx.drawPlaceholder}</span>
                  </div>
                )}
                <button
                  type="button"
                  disabled={!hasDrawn}
                  onClick={initCanvas}
                  className="absolute top-2 end-2 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition disabled:opacity-40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {tx.clearBtn}
                </button>
              </div>
              <button
                type="button"
                disabled={!hasDrawn}
                onClick={handleConfirmDraw}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition"
              >
                <Check className="w-5 h-5" />
                {tx.confirmDrawBtn}
              </button>
            </div>
          )}

          {mode === 'type' && (
            <div className="space-y-3">
              <input
                type="text"
                aria-label={tx.typePlaceholder}
                value={typedName}
                onChange={(e) => setTypedName(e.target.value)}
                placeholder={tx.typePlaceholder}
                className="w-full px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <div className="h-24 rounded-xl border border-slate-200 dark:border-slate-700 bg-white flex items-center justify-center p-4">
                {typedName.trim() ? (
                  <span
                    className="text-2xl sm:text-3xl font-extrabold italic select-none"
                    style={{ color: penColor }}
                  >
                    {typedName}
                  </span>
                ) : (
                  <span className="text-xs text-slate-400">{tx.typePreviewHint}</span>
                )}
              </div>
              <button
                type="button"
                disabled={!typedName.trim()}
                onClick={handleConfirmTyped}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition"
              >
                <Check className="w-5 h-5" />
                {tx.confirmTypeBtn}
              </button>
            </div>
          )}

          {mode === 'upload' && (
            <label className="flex flex-col items-center justify-center h-40 border-2 border-dashed border-blue-400 bg-blue-50/40 dark:bg-slate-900/50 rounded-2xl cursor-pointer hover:bg-blue-50 transition p-4 text-center">
              <Upload className="w-8 h-8 text-blue-600 mb-2" />
              <span className="font-bold text-sm text-slate-800 dark:text-slate-200">{tx.uploadTitle}</span>
              <span className="text-xs text-slate-500 mt-1">{tx.uploadHint}</span>
              <input type="file" accept="image/*" onChange={handleFileUpload} className="hidden" />
            </label>
          )}
        </div>
      </div>
    </div>
  );
};

export default SignatureModal;
