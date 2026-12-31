/** Presentation: one page fills the screen; a tap goes on, the bar at the bottom steps, plays and leaves. */
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Moon, Pause, Play, X } from 'lucide-react';
import type { DocumentSession } from '../hooks/useDocumentSession';
import { useLayer } from './back';
import { IconButton } from './ui';
import { useStrings } from './strings';
import { useMobileStore } from './mobileStore';
import { PdfPageWorkspace } from '../components/PdfPageWorkspace';
import { useUiStore } from '../state/uiStore';

export default function Presentation({ session }: { session: DocumentSession }) {
  const t = useStrings();
  const lang = useUiStore((s) => s.lang);
  const close = () => useMobileStore.setState({ presenting: false });
  useLayer(true, 'presentation', close);
  const area = useRef<HTMLElement | null>(null);
  const [scale, setScale] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [black, setBlack] = useState(false);
  const { pdfDoc, currentPage, totalPages, jumpToPage } = session;

  useEffect(() => {
    if (!pdfDoc) return;
    let active = true;
    const fit = async () => {
      const page = await pdfDoc.getPage(currentPage);
      const size = page.getViewport({ scale: 1 });
      const box = area.current;
      if (active && box)
        setScale(Math.min((box.clientWidth - 16) / size.width, (box.clientHeight - 16) / size.height));
    };
    void fit();
    window.addEventListener('resize', fit);
    return () => {
      active = false;
      window.removeEventListener('resize', fit);
    };
  }, [pdfDoc, currentPage]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => jumpToPage(currentPage >= totalPages ? 1 : currentPage + 1), 8000);
    return () => window.clearInterval(timer);
  }, [playing, currentPage, totalPages, jumpToPage]);

  if (!pdfDoc) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.present}
      className="fixed inset-0 z-40 bg-black text-white flex flex-col"
    >
      <main
        ref={area}
        dir="ltr"
        className="flex-1 min-h-0 overflow-hidden flex items-center justify-center pt-[env(safe-area-inset-top)]"
        onClick={() => (black ? setBlack(false) : jumpToPage(currentPage + 1))}
      >
        <div className={black ? 'invisible' : 'pointer-events-none [&>div]:!p-0'}>
          <PdfPageWorkspace
            pdfDoc={pdfDoc}
            currentPage={currentPage}
            totalPages={totalPages}
            pageViewMode="single"
            scrollToPageSignal={null}
            onPageVisibleInScroll={() => {}}
            onJumpToPage={jumpToPage}
            scale={scale}
            nightPaperMode={false}
            activeTool="hand"
            onResetToolToSelect={() => {}}
            annotations={session.annotations}
            formFields={session.formFields}
            highlightFormFields={false}
            isViewOnlyLocked
            onUpdateFormField={() => {}}
            selectedAnnotationId={null}
            onSelectAnnotation={() => {}}
            onAddAnnotation={() => {}}
            onUpdateAnnotation={() => {}}
            onDeleteAnnotation={() => {}}
            onDuplicateAnnotation={() => {}}
            watermark={session.watermark}
            pageNumbers={session.pageNumbers}
            defaultColor="#000000"
            lang={lang}
            touch={{ lockMarks: true, onEditText: () => {}, toolStyle: () => ({}) }}
          />
        </div>
      </main>
      <div className="shrink-0 flex flex-wrap items-center justify-center gap-[8px] p-[8px] pb-[max(8px,env(safe-area-inset-bottom))]">
        <IconButton icon={X} label={t.close} onClick={close} />
        <IconButton
          icon={ChevronLeft}
          mirrored
          label={t.prevPage}
          disabled={currentPage <= 1}
          onClick={() => jumpToPage(currentPage - 1)}
        />
        <span role="status" dir="ltr" className="min-w-[56px] text-center font-extrabold tabular-nums">
          {currentPage} / {totalPages}
        </span>
        <IconButton
          icon={ChevronRight}
          mirrored
          label={t.nextPage}
          disabled={currentPage >= totalPages}
          onClick={() => jumpToPage(currentPage + 1)}
        />
        <IconButton
          icon={playing ? Pause : Play}
          label={lang === 'ar' ? 'تشغيل تلقائي' : 'Play automatically'}
          aria-pressed={playing}
          onClick={() => setPlaying(!playing)}
        />
        <IconButton
          icon={Moon}
          label={lang === 'ar' ? 'شاشة سوداء' : 'Black screen'}
          aria-pressed={black}
          onClick={() => setBlack(!black)}
        />
      </div>
    </div>
  );
}
