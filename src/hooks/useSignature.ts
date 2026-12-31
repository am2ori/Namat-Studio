import React, { useEffect, useRef, useState } from 'react';
import { cleanPicture, needsCleaning, plainDataUrl } from '../services/cleanPicture';
import { showToast, useUiStore } from '../state/uiStore';

/** Where saved signatures live, where that is not the web view's storage. */
export interface SignatureStore {
  load(): Promise<string[]>;
  save(signatures: string[]): Promise<void>;
}

interface SignatureDeps {
  /** Left out: the web view's storage, as on the desktop and the web. Must be the same object on every render. */
  store?: SignatureStore;
  isOpen: boolean;
  onClose: () => void;
  onSelectSignature: (dataUrl: string) => void;
}

/** Drawing, typing or uploading a signature, and the ones kept from before: the same in every interface. */
export function useSignature({ isOpen, onClose, onSelectSignature, store }: SignatureDeps) {
  const [mode, setMode] = useState<'draw' | 'type' | 'upload'>('draw');
  const [penColor, setPenColor] = useState<string>('#1d4ed8');
  const [typedName, setTypedName] = useState<string>('');
  const [savedSignatures, setSavedSignatures] = useState<string[]>(() => {
    if (store) return []; // they arrive in a moment
    try {
      const raw =
        localStorage.getItem('namat_saved_signatures') ?? localStorage.getItem('uts_pdf_saved_signatures');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // The list as it is, also after the sheet that showed it was closed: a change must not be lost with it.
  const list = useRef(savedSignatures);
  const ready = useRef<Promise<unknown>>(Promise.resolve());
  const writes = useRef<Promise<unknown>>(Promise.resolve());

  const couldNotKeep = (err: unknown) => {
    console.warn('Could not keep the signatures:', err);
    showToast(
      useUiStore.getState().lang === 'ar' ? 'تعذر حفظ التوقيع على الجهاز' : 'Could not keep the signature',
      'problem'
    );
  };

  const change = (make: (current: string[]) => string[]) => {
    const apply = () => {
      list.current = make(list.current);
      setSavedSignatures(list.current);
      const next = list.current;
      if (store) writes.current = writes.current.then(() => store.save(next)).catch(couldNotKeep);
      else {
        try {
          localStorage.setItem('namat_saved_signatures', JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
      }
    };
    if (store) void ready.current.then(apply);
    else apply();
  };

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
    change((current) => [dataUrl, ...current.filter((s) => s !== dataUrl)].slice(0, 4));
    onSelectSignature(dataUrl);
    onClose();
  };

  const handleConfirmDraw = () => {
    if (!canvasRef.current || !hasDrawn) return;
    saveAndUse(plainDataUrl(canvasRef.current.toDataURL('image/png')));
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

    saveAndUse(plainDataUrl(canvas.toDataURL('image/png')));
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

  /** Signatures that were kept before pictures were cleaned. Until that is done they are not offered. */
  const cleanOld = async (kept: string[]) => {
    if (!kept.some(needsCleaning)) return;
    const cleaned = new Map<string, string>();
    for (const signature of kept.filter(needsCleaning)) {
      // One that fails stays kept, is not offered, and is tried again next time.
      await cleanPicture(signature)
        .then((c) => cleaned.set(signature, c))
        .catch((err: unknown) => console.warn('Could not clean a signature:', err));
    }
    change((current) => current.map((s) => cleaned.get(s) ?? s));
    if (!store) localStorage.removeItem('uts_pdf_saved_signatures');
  };

  useEffect(() => {
    if (!store) {
      void cleanOld(list.current);
      return;
    }
    ready.current = store
      .load()
      .then((kept) => {
        list.current = kept;
        setSavedSignatures(kept);
        void cleanOld(kept);
      })
      .catch(couldNotKeep);
    // Once, when the signatures are shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shownSignatures = savedSignatures.filter((s) => !needsCleaning(s));

  const deleteSavedSignature = (idx: number) => {
    const gone = shownSignatures[idx];
    change((current) => current.filter((s) => s !== gone));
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
