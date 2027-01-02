/** Sheets that put something on the page: words, a stamp, a signature; and what can be done at a place. */
import { useEffect, useRef, useState } from 'react';
import { Trash2, Upload } from 'lucide-react';
import { useSignature, type SignatureStore } from '../../hooks/useSignature';
import { signatureStore } from '../signatureStore';
import { customStampDataUrl, presetStampDataUrl, secondLineOf, STAMP_PRESETS } from '../../services/stamps';
import { getPlatform } from '../../platform';
import { showToast, useUiStore } from '../../state/uiStore';
import { closeAllSheets, closeSheet } from '../mobileStore';
import { Choices, FIELD, IconButton, PRIMARY, Row, Sheet, Toggle } from '../ui';
import { useStrings } from '../strings';
import type { SheetContext } from './context';

const useWords = () => {
  const lang = useUiStore((s) => s.lang);
  return (arabic: string, english: string) => (lang === 'ar' ? arabic : english);
};

/** The words go onto the page as they are typed: closing the sheet in any way keeps them. */
export function TextSheet({ session, annotationOps, id }: SheetContext & { id: string }) {
  const t = useStrings();
  const mark = session.annotations.find((a) => a.id === id);
  if (!mark) return null;
  return (
    <Sheet name="text" title={t.writeText}>
      <textarea
        autoFocus
        rows={4}
        dir="auto"
        aria-label={t.writeText}
        placeholder={t.writePlaceholder}
        value={mark.text ?? ''}
        onChange={(e) => annotationOps.handleUpdateAnnotation(id, { text: e.target.value })}
        className={FIELD}
      />
      <button type="button" className={PRIMARY} onClick={() => closeSheet('text')}>
        {t.done}
      </button>
    </Sheet>
  );
}

export function StampsSheet({ annotationOps }: SheetContext) {
  const w = useWords();
  const lang = useUiStore((s) => s.lang);
  const [includeDate, setIncludeDate] = useState(true);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const insert = (dataUrl: string) => {
    closeAllSheets();
    annotationOps.insertGraphicOnCurrentPage('stamp', dataUrl, 0.3, 0.11);
  };
  const custom = customStampDataUrl(title, subtitle, includeDate, lang);
  return (
    <Sheet name="stamps" title={w('أختام جاهزة', 'Ready stamps')}>
      <Toggle
        label={w('إضافة تاريخ اليوم داخل الختم', "Add today's date to the stamp")}
        checked={includeDate}
        onChange={setIncludeDate}
      />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,8.5rem),1fr))] gap-[8px]">
        {STAMP_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => insert(presetStampDataUrl(preset, lang, includeDate))}
            className="min-h-[64px] rounded-xl border-2 px-[8px] py-[4px] flex flex-col items-center justify-center font-extrabold"
            style={{ backgroundColor: preset.bgColor, borderColor: preset.borderColor, color: preset.color }}
          >
            <span>{lang === 'ar' ? preset.titleAr : preset.titleEn}</span>
            {lang === 'ar' && <span className="text-xs">{secondLineOf(preset, lang)}</span>}
          </button>
        ))}
      </div>
      <h3 className="pt-[8px] font-extrabold">{w('ختمك الخاص', 'Your own stamp')}</h3>
      <label className="flex flex-col gap-[4px] font-bold">
        {w('العنوان', 'Title')}
        <input className={FIELD} dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="flex flex-col gap-[4px] font-bold">
        {w('السطر الثاني', 'Second line')}
        <input className={FIELD} dir="auto" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} />
      </label>
      {custom && <img src={custom} alt="" className="w-[280px] max-w-full self-center" />}
      <button type="button" className={PRIMARY} disabled={!custom} onClick={() => custom && insert(custom)}>
        {w('وضع الختم', 'Place stamp')}
      </button>
    </Sheet>
  );
}

let store: SignatureStore | undefined;
/** The app's own files where the native part offers them, one object for the whole run. */
function inAppStore(): SignatureStore | undefined {
  const shell = getPlatform().mobile;
  if (shell && !store) store = signatureStore(shell);
  return store;
}

/** A drawing that was not yet used, kept while the sheet is closed. */
let drawingDraft: string | null = null;

export function SignatureSheet({ annotationOps }: SheetContext) {
  const w = useWords();
  const used = useRef(false);
  const s = useSignature({
    store: inAppStore(),
    isOpen: true,
    onClose: () => closeAllSheets(),
    onSelectSignature: (dataUrl) => {
      used.current = true;
      drawingDraft = null;
      annotationOps.insertGraphicOnCurrentPage('signature', dataUrl, 0.3, 0.11);
    },
  });
  const [restored, setRestored] = useState(Boolean(drawingDraft));
  const drawn = useRef(false);
  drawn.current = s.hasDrawn;
  const { canvasRef } = s;
  useEffect(() => {
    if (drawingDraft) {
      const picture = new Image();
      picture.onload = () => canvasRef.current?.getContext('2d')?.drawImage(picture, 0, 0);
      picture.src = drawingDraft;
    }
    const canvas = canvasRef.current;
    return () => {
      if (canvas && drawn.current && !used.current) drawingDraft = canvas.toDataURL('image/png');
    };
  }, [canvasRef]);

  const shell = getPlatform().mobile;
  const choose = async () => {
    try {
      const picture = await shell?.pickImage();
      if (picture) await s.placePicture(new Blob([picture.bytes]));
    } catch (err) {
      console.error('Picture picker:', err);
      showToast(w('تعذرت قراءة الصورة', 'Could not read the picture'), 'problem');
    }
  };

  const canUse = s.hasDrawn || restored;
  const placeDrawing = () => {
    if (s.hasDrawn) s.handleConfirmDraw();
    else if (drawingDraft) s.keepAndInsert(drawingDraft);
  };
  return (
    <Sheet name="signature" title={w('توقيعك', 'Your signature')}>
      {s.savedSignatures.length > 0 && (
        <ul aria-label={w('تواقيعك المحفوظة', 'Saved signatures')} className="flex flex-col gap-[8px]">
          {s.savedSignatures.map((sig, i) => (
            <li key={sig.slice(-40)} className="flex items-center gap-[8px]">
              <button
                type="button"
                aria-label={w(`وضع التوقيع المحفوظ ${i + 1}`, `Place saved signature ${i + 1}`)}
                onClick={() => s.insertSaved(sig)}
                className="flex-1 min-w-0 h-[64px] rounded-xl border border-stone-300 bg-white p-[6px] flex items-center justify-center"
              >
                <img src={sig} alt="" className="max-h-full max-w-full" />
              </button>
              <IconButton
                icon={Trash2}
                label={w(`حذف التوقيع المحفوظ ${i + 1}`, `Delete saved signature ${i + 1}`)}
                onClick={() => s.deleteSavedSignature(i)}
              />
            </li>
          ))}
        </ul>
      )}
      <Choices
        label={w('الطريقة', 'How')}
        value={s.mode}
        onChange={s.setMode}
        options={[
          { id: 'draw', label: w('رسم', 'Draw') },
          { id: 'type', label: w('كتابة الاسم', 'Type name') },
          ...(shell || import.meta.env.DEV ? [{ id: 'upload' as const, label: w('صورة', 'Picture') }] : []),
        ]}
      />
      {s.mode !== 'upload' && (
        <Choices
          label={w('لون الحبر', 'Ink colour')}
          value={s.penColor}
          onChange={s.setPenColor}
          options={[
            { id: '#1d4ed8', label: w('أزرق', 'Blue') },
            { id: '#0f172a', label: w('أسود', 'Black') },
            { id: '#dc2626', label: w('أحمر', 'Red') },
            { id: '#047857', label: w('أخضر', 'Green') },
          ]}
        />
      )}
      <div className={`${s.mode === 'draw' ? 'flex' : 'hidden'} flex-col gap-[12px]`}>
        <canvas
          ref={s.canvasRef}
          width={600}
          height={220}
          role="img"
          aria-label={w('ارسم توقيعك هنا', 'Draw your signature here')}
          onPointerDown={s.handlePointerDown}
          onPointerMove={s.handlePointerMove}
          onPointerUp={s.handlePointerUp}
          onPointerCancel={s.handlePointerUp}
          className="w-full aspect-[600/220] shrink-0 rounded-xl border-2 border-dashed border-stone-400 bg-white touch-none"
        />
        <Row
          icon={Trash2}
          label={w('مسح الرسم', 'Clear drawing')}
          disabled={!canUse}
          onClick={() => {
            drawingDraft = null;
            setRestored(false);
            s.initCanvas();
          }}
        />
        <button type="button" className={PRIMARY} disabled={!canUse} onClick={placeDrawing}>
          {w('وضع التوقيع على الصفحة', 'Place signature on the page')}
        </button>
      </div>
      {s.mode === 'type' && (
        <form
          className="flex flex-col gap-[12px]"
          onSubmit={(e) => {
            e.preventDefault();
            s.handleConfirmTyped();
          }}
        >
          <label className="flex flex-col gap-[4px] font-bold">
            {w('اسمك', 'Your name')}
            <input
              className={FIELD}
              dir="auto"
              value={s.typedName}
              onChange={(e) => s.setTypedName(e.target.value)}
            />
          </label>
          {s.typedPicture && (
            <img
              src={s.typedPicture}
              alt=""
              className="w-full aspect-[600/220] shrink-0 rounded-xl border border-stone-300 bg-white"
            />
          )}
          <button type="submit" className={PRIMARY} disabled={!s.typedPicture}>
            {w('وضع التوقيع على الصفحة', 'Place signature on the page')}
          </button>
        </form>
      )}
      {s.mode === 'upload' && (
        <>
          <Row
            icon={Upload}
            label={w('اختيار صورة التوقيع', 'Choose a picture of your signature')}
            onClick={() => void choose()}
          />
          {import.meta.env.DEV && (
            <input
              type="file"
              accept="image/*"
              onChange={s.handleFileUpload}
              aria-label={w('صورة التوقيع', 'Signature picture')}
            />
          )}
        </>
      )}
    </Sheet>
  );
}

export function ContextSheet({ contextMenus }: SheetContext) {
  const t = useStrings();
  return (
    <Sheet name="context" title={t.contextTitle}>
      {contextMenus.contextMenu?.items.map((item) => (
        <Row
          key={item.id}
          label={item.label}
          danger={item.danger}
          disabled={item.disabled}
          onClick={() => {
            closeAllSheets();
            contextMenus.closeContextMenu();
            item.onSelect();
          }}
        />
      ))}
    </Sheet>
  );
}
