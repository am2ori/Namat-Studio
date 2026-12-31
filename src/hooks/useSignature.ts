import React, { useEffect, useRef, useState } from 'react';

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
    savedSignatures,
    canvasRef,
    hasDrawn,
    initCanvas,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleConfirmDraw,
    handleConfirmTyped,
    handleFileUpload,
    deleteSavedSignature,
    insertSaved,
    keepAndInsert: saveAndUse,
  };
}
