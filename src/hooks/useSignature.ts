import React, { useEffect, useRef, useState } from 'react';
import { cleanPicture, needsCleaning } from '../services/cleanPicture';
import { showToast, useUiStore } from '../state/uiStore';

interface SignatureDeps {
  isOpen: boolean;
  onClose: () => void;
  onSelectSignature: (dataUrl: string) => void;
}

/** Drawing, typing or uploading a signature, and the ones kept from before: the same in every interface. */
export function useSignature({ isOpen, onClose, onSelectSignature }: SignatureDeps) {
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

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);

  useEffect(() => {
    if (isOpen && mode === 'draw') {
      // The canvas is new and blank. Clearing it a moment later could wipe a stroke that was already made.
      setHasDrawn(false);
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

  /** A signature from a picture: drawn anew, without what the camera wrote into it, then kept and placed. */
  const placePicture = async (picture: Blob | string) => {
    try {
      saveAndUse(await cleanPicture(picture));
    } catch (err) {
      console.warn('Could not read the picture:', err);
      showToast(
        useUiStore.getState().lang === 'ar' ? 'تعذرت قراءة الصورة' : 'Could not read the picture',
        'problem'
      );
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void placePicture(file);
    e.target.value = '';
  };

  // Signatures that were kept before pictures were cleaned. Until that is done they are not offered.
  useEffect(() => {
    if (!savedSignatures.some(needsCleaning)) return;
    void (async () => {
      const cleaned = new Map<string, string>();
      for (const signature of savedSignatures.filter(needsCleaning)) {
        // One that cannot be read cannot be shown either: it is let go.
        await cleanPicture(signature)
          .then((c) => cleaned.set(signature, c))
          .catch(() => {});
      }
      setSavedSignatures((current) => {
        const next = current.flatMap((s) => (needsCleaning(s) ? (cleaned.get(s) ?? []) : s));
        localStorage.setItem('namat_saved_signatures', JSON.stringify(next));
        localStorage.removeItem('uts_pdf_saved_signatures');
        return next;
      });
    })();
    // Once, on what was there when the signatures were shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shownSignatures = savedSignatures.filter((s) => !needsCleaning(s));

  const deleteSavedSignature = (idx: number) => {
    const updated = savedSignatures.filter((s) => s !== shownSignatures[idx]);
    setSavedSignatures(updated);
    localStorage.setItem('namat_saved_signatures', JSON.stringify(updated));
  };

  const insertSaved = (dataUrl: string) => {
    onSelectSignature(dataUrl);
    onClose();
  };

  return {
    mode,
    setMode,
    penColor,
    setPenColor,
    typedName,
    setTypedName,
    savedSignatures: shownSignatures,
    canvasRef,
    hasDrawn,
    initCanvas,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleConfirmDraw,
    handleConfirmTyped,
    handleFileUpload,
    placePicture,
    deleteSavedSignature,
    insertSaved,
    keepAndInsert: saveAndUse,
  };
}
