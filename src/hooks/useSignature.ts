import React, { useEffect, useRef, useState } from 'react';
import { cleanPicture, needsCleaning, plainDataUrl, SIGNATURE_PICTURE } from '../services/cleanPicture';
import { signatureList, type SignatureStore } from '../services/signatureList';
import { showToast, useUiStore } from '../state/uiStore';

export type { SignatureStore };

/** In pixels of the picture, which is 600 by 220. */
const PEN_WIDTH = 4.5;

interface Stroke {
  id: number;
  type: string;
  /** The picture before a finger came down, to give it back should a pen follow. */
  before: ImageData | null;
  last: { x: number; y: number };
  /** Where the drawn line ends. */
  from: { x: number; y: number };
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

  const kept = store ? signatureList(store) : null;
  // The list in the web view's storage as it is now: a change must not be lost when the sheet that showed it is closed.
  const list = useRef(savedSignatures);

  const couldNotKeep = (err: unknown) => {
    console.warn('Could not keep the signatures:', err);
    showToast(
      useUiStore.getState().lang === 'ar' ? 'تعذر حفظ التوقيع على الجهاز' : 'Could not keep the signature',
      'problem'
    );
  };

  /** Shows and keeps another list. In the web view's storage the answer says at once whether it was written. */
  const change = (make: (current: string[]) => string[]): boolean => {
    if (kept) {
      void kept.change(make).then(setSavedSignatures).catch(couldNotKeep);
      return false;
    }
    list.current = make(list.current);
    setSavedSignatures(list.current);
    try {
      localStorage.setItem('namat_saved_signatures', JSON.stringify(list.current));
      return true;
    } catch (err) {
      couldNotKeep(err);
      return false;
    }
  };

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  /** The one pointer that draws, and where its line has got to. A ref: a move must not wait for a render. */
  const stroke = useRef<Stroke | null>(null);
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
    stroke.current = null;
    setHasDrawn(false);
  };

  /** The line being drawn here. One that was cut off by closing the pad does not hold this canvas, and is over. */
  const lineOn = (canvas: HTMLCanvasElement) =>
    stroke.current && canvas.hasPointerCapture(stroke.current.id) ? stroke.current : null;

  /** Where the pointer is, in the pixels of the picture. */
  const pointsOf = (canvas: HTMLCanvasElement, events: { clientX: number; clientY: number }[]) => {
    const rect = canvas.getBoundingClientRect();
    const [x, y] = [canvas.width / rect.width, canvas.height / rect.height];
    return events.map((e) => ({ x: (e.clientX - rect.left) * x, y: (e.clientY - rect.top) * y }));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const ctx = canvas.getContext('2d')!;
    // What comes while a line is drawn, the palm of the hand, is not drawn along. A pen wins over a finger: what the
    // finger drew since it came down goes.
    const other = lineOn(canvas);
    if (other) {
      if (e.pointerType !== 'pen' || other.type !== 'touch') return;
      if (other.before) ctx.putImageData(other.before, 0, 0);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const [at] = pointsOf(canvas, [e]);
    const before = e.pointerType === 'touch' ? ctx.getImageData(0, 0, canvas.width, canvas.height) : null;
    stroke.current = { id: e.pointerId, type: e.pointerType, before, last: at, from: at };

    ctx.strokeStyle = penColor;
    ctx.fillStyle = penColor;
    ctx.lineWidth = PEN_WIDTH;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // A dot at once, as wide as the pen: the dots of letters are taps.
    ctx.beginPath();
    ctx.arc(at.x, at.y, PEN_WIDTH / 2, 0, Math.PI * 2);
    ctx.fill();
    setHasDrawn(true);
  };

  /**
   * Only the new piece: a curve from the middle of the last two points to the middle of the next two, bent by the point
   * between, so that a fast line has no corners.
   */
  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const line = canvas && lineOn(canvas);
    if (!line || line.id !== e.pointerId) return;
    const ctx = canvas.getContext('2d')!;
    // The places passed since the last event, where the system tells of them.
    const passed = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const to of pointsOf(canvas, passed.length ? passed : [e])) {
      const middle = { x: (line.last.x + to.x) / 2, y: (line.last.y + to.y) / 2 };
      ctx.beginPath();
      ctx.moveTo(line.from.x, line.from.y);
      ctx.quadraticCurveTo(line.last.x, line.last.y, middle.x, middle.y);
      ctx.stroke();
      line.from = middle;
      line.last = to;
    }
  };

  /** Also when the system takes the pointer away: what is drawn stays. */
  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const line = canvas && lineOn(canvas);
    if (!line || line.id !== e.pointerId) return;
    const ctx = canvas.getContext('2d')!;
    ctx.beginPath();
    ctx.moveTo(line.from.x, line.from.y);
    ctx.lineTo(line.last.x, line.last.y);
    ctx.stroke();
    stroke.current = null;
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
      saveAndUse(await cleanPicture(picture, SIGNATURE_PICTURE));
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

  /** Signatures that were kept before pictures were cleaned and made small. Those not cleaned yet are not offered. */
  const cleanOld = async (signatures: string[]) => {
    const old = signatures.filter((s) => needsCleaning(s) || s.length > SIGNATURE_PICTURE.maxLength);
    if (old.length === 0) return;
    const cleaned = new Map<string, string>();
    for (const signature of old) {
      // One that fails stays kept and is tried again next time.
      await cleanPicture(signature, SIGNATURE_PICTURE)
        .then((c) => cleaned.set(signature, c))
        .catch((err: unknown) => console.warn('Could not clean a signature:', err));
    }
    // The old key goes only once they are written under the new one.
    if (change((current) => current.map((s) => cleaned.get(s) ?? s))) {
      localStorage.removeItem('uts_pdf_saved_signatures');
    }
  };

  useEffect(() => {
    if (!kept) {
      void cleanOld(list.current);
      return;
    }
    void kept
      .load()
      .then((signatures) => {
        setSavedSignatures(signatures);
        return cleanOld(signatures);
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
