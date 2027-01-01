/**
 * The slideshow of the app with controls for fingers. All it does (laser, pen on the slide, playing by itself, zoom,
 * black screen, page pictures, elapsed time) is the shared slideshow's own.
 */
import {
  ChevronLeft,
  ChevronRight,
  CircleDot,
  LayoutGrid,
  MonitorOff,
  Pause,
  PenTool,
  Play,
  Scan,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { LazyThumbFrame } from '../components/LazyThumbFrame';
import { PageThumb } from '../components/PageThumb';
import { PresentationModeModal, type SlideShowControls } from '../components/PresentationModeModal';
import type { DocumentSession } from '../hooks/useDocumentSession';
import { useUiStore } from '../state/uiStore';
import { useLayer } from './back';
import { useMobileStore } from './mobileStore';
import { FOCUS, IconButton } from './ui';
import { useStrings } from './strings';

function Dock({ c, session }: { c: SlideShowControls; session: DocumentSession }) {
  const t = useStrings();
  const ar = useUiStore((s) => s.lang) === 'ar';
  const w = (arabic: string, english: string) => (ar ? arabic : english);
  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      data-testid="slideshow-controls"
      className={`fixed inset-x-0 bottom-0 z-50 bg-slate-900/95 flex flex-col gap-[8px] p-[8px] pb-[max(8px,var(--safe-bottom))] ps-[max(8px,var(--safe-start))] pe-[max(8px,var(--safe-end))] transition-opacity max-h-[70%] overflow-y-auto ${c.shown ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
    >
      {c.pagesShown && (
        <ul
          aria-label={t.thumbnails}
          className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-[8px]"
        >
          {Array.from({ length: c.totalPages }, (_, i) => (
            <li key={i}>
              <button
                type="button"
                aria-label={t.page(i + 1)}
                aria-current={c.currentPage === i + 1 ? 'page' : undefined}
                onClick={() => {
                  session.jumpToPage(i + 1);
                  c.togglePages();
                }}
                className={`w-full rounded-xl border-2 p-[4px] flex flex-col items-center ${c.currentPage === i + 1 ? 'border-rose-500' : 'border-slate-700'} ${FOCUS}`}
              >
                <LazyThumbFrame
                  pageNumber={i + 1}
                  hasThumb={!!session.thumbnails[i]}
                  requestThumbnail={session.requestThumbnail}
                  cancelThumbnail={session.cancelThumbnail}
                  className="w-full h-[96px] flex items-center justify-center"
                >
                  {session.thumbnails[i] && (
                    <PageThumb
                      pageNumber={i + 1}
                      src={session.thumbnails[i]}
                      alt=""
                      className="max-w-full max-h-full"
                    />
                  )}
                </LazyThumbFrame>
                <span aria-hidden="true" className="text-xs font-bold">
                  {i + 1}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div
        role="toolbar"
        aria-label={t.present}
        className="flex flex-wrap items-center justify-center gap-[8px]"
      >
        <IconButton icon={X} label={t.close} onClick={c.close} />
        <IconButton
          icon={ChevronLeft}
          mirrored
          label={t.prevPage}
          disabled={c.currentPage <= 1}
          onClick={c.previous}
        />
        <span role="status" dir="ltr" className="min-w-[56px] text-center font-extrabold tabular-nums">
          {c.currentPage} / {c.totalPages}
        </span>
        <IconButton
          icon={ChevronRight}
          mirrored
          label={t.nextPage}
          disabled={c.currentPage >= c.totalPages && !c.playing}
          onClick={c.next}
        />
        <IconButton
          icon={LayoutGrid}
          label={t.thumbnails}
          aria-pressed={c.pagesShown}
          onClick={c.togglePages}
        />
        <IconButton
          icon={CircleDot}
          label={w('مؤشر ليزر', 'Laser pointer')}
          aria-pressed={c.tool === 'laser'}
          onClick={() => c.setTool(c.tool === 'laser' ? 'none' : 'laser')}
        />
        <IconButton
          icon={PenTool}
          label={w('قلم على الشريحة', 'Pen on the slide')}
          aria-pressed={c.tool === 'pen'}
          onClick={() => c.setTool(c.tool === 'pen' ? 'none' : 'pen')}
        />
        {c.canClearPen && (
          <IconButton
            icon={Trash2}
            label={w('مسح رسم الشريحة', 'Clear the pen on this slide')}
            onClick={c.clearPen}
          />
        )}
        <IconButton
          icon={c.playing ? Pause : Play}
          label={w('تشغيل تلقائي', 'Play automatically')}
          aria-pressed={c.playing}
          onClick={c.togglePlaying}
        />
        <select
          aria-label={w('مدة عرض الشريحة', 'Time per slide')}
          value={c.secondsPerSlide}
          onChange={(e) => c.setSecondsPerSlide(Number(e.target.value))}
          className="min-h-[48px] min-w-[64px] rounded-xl bg-slate-800 text-white font-bold px-[8px]"
        >
          {[5, 8, 15, 30].map((s) => (
            <option key={s} value={s}>
              {w(`${s} ث`, `${s}s`)}
            </option>
          ))}
        </select>
        <IconButton icon={ZoomOut} label={t.zoomOut} onClick={() => c.zoomBy(-0.15)} />
        <IconButton icon={Scan} label={t.fitPage} onClick={c.fit} />
        <IconButton icon={ZoomIn} label={t.zoomIn} onClick={() => c.zoomBy(0.15)} />
        <IconButton icon={MonitorOff} label={w('شاشة سوداء', 'Black screen')} onClick={c.blackOut} />
        <span className="font-mono text-sm font-bold text-emerald-300" dir="ltr">
          {c.elapsed}
        </span>
      </div>
    </div>
  );
}

export default function Presentation({ session }: { session: DocumentSession }) {
  const lang = useUiStore((s) => s.lang);
  const close = () => useMobileStore.setState({ presenting: false });
  useLayer(true, 'presentation', close);
  if (!session.pdfDoc) return null;
  return (
    <PresentationModeModal
      isOpen
      onClose={close}
      pdfDoc={session.pdfDoc}
      currentPage={session.currentPage}
      totalPages={session.totalPages}
      onChangePage={session.jumpToPage}
      annotations={session.annotations}
      formFields={session.formFields}
      watermark={session.watermark}
      pageNumbers={session.pageNumbers}
      thumbnails={session.thumbnails}
      requestThumbnail={session.requestThumbnail}
      cancelThumbnail={session.cancelThumbnail}
      lang={lang}
      dock={(controls) => <Dock c={controls} session={session} />}
    />
  );
}
