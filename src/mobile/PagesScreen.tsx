/** The pages as a grid: press and hold to choose several, drag to move, what can be done with them at the bottom. */
import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCheck,
  CheckSquare,
  Copy,
  FilePlus2,
  MoveLeft,
  MoveRight,
  RotateCcw,
  RotateCw,
  Scissors,
  SquarePlus,
  Trash2,
  Redo2,
  Undo2,
  X,
} from 'lucide-react';
import { LazyThumbFrame } from '../components/LazyThumbFrame';
import { PageThumb } from '../components/PageThumb';
import type { DocumentSession } from '../hooks/useDocumentSession';
import type { usePageOperations } from '../hooks/usePageOperations';
import type { useAnnotationActions } from '../hooks/useAnnotationActions';
import { isNativeContent } from '../services/nativeCopy';
import { readContent } from '../services/pdfContent';
import { canRedo, canUndo } from '../state/history';
import { opening } from '../services/opening';
import { getPlatform } from '../platform';
import { showToast } from '../state/uiStore';
import { useLayer } from './back';
import { FitTitle } from './FitTitle';
import { useLowRoom } from './useLowRoom';
import { FOCUS, IconButton, SidewaysRow, TileButton } from './ui';
import { usePageBatch } from './usePageBatch';
import { useStrings } from './strings';

export interface PagesScreenProps {
  session: DocumentSession;
  pageOps: ReturnType<typeof usePageOperations>;
  annotationOps: ReturnType<typeof useAnnotationActions>;
  onExtract: (pages: number[]) => void;
  onView: (page: number) => void;
  onDone: () => void;
  busy: string | null;
}

export function PagesScreen({
  session,
  pageOps,
  annotationOps,
  onExtract,
  onView,
  onDone,
  busy,
}: PagesScreenProps) {
  const t = useStrings();
  const batch = usePageBatch(session, annotationOps.recordHistory);
  const { totalPages, currentPage } = session;
  const [selecting, setSelecting] = useState(false);
  const [chosen, setChosen] = useState<number[]>([]);
  const grid = useRef<HTMLUListElement | null>(null);
  const [drag, setDrag] = useState<{ from: number; over: number | null } | null>(null);
  // The numbers of the chosen pages mean other pages once pages are added or deleted.
  useEffect(() => setChosen([]), [totalPages]);

  const stopSelecting = () => {
    setSelecting(false);
    setChosen([]);
  };
  useLayer(true, 'pages', onDone);
  useLayer(selecting, 'selection', stopSelecting);

  const toggle = (page: number) =>
    setChosen((c) => (c.includes(page) ? c.filter((p) => p !== page) : [...c, page].sort((a, b) => a - b)));

  // Press and hold chooses; moving the held finger drags the page to another place.
  const hold = useRef<{ page: number; x: number; y: number; timer: number; held: boolean } | null>(null);
  const moved = useRef(false);
  useEffect(() => {
    const list = grid.current;
    if (!list) return;
    const stopScroll = (e: TouchEvent) => {
      if (hold.current?.held) e.preventDefault();
    };
    list.addEventListener('touchmove', stopScroll, { passive: false });
    return () => list.removeEventListener('touchmove', stopScroll);
  }, []);

  const down = (page: number) => (e: React.PointerEvent) => {
    moved.current = false;
    const state = { page, x: e.clientX, y: e.clientY, timer: 0, held: false };
    state.timer = window.setTimeout(() => {
      state.held = true;
      moved.current = true; // the click that follows is not a second choice
      setSelecting(true);
      setChosen((c) => (c.includes(page) ? c : [...c, page].sort((a, b) => a - b)));
    }, 450);
    hold.current = state;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const state = hold.current;
    if (!state) return;
    const far = Math.hypot(e.clientX - state.x, e.clientY - state.y) > 12;
    if (!state.held) {
      if (far) window.clearTimeout(state.timer);
      return;
    }
    if (!far && !drag) return;
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-page-card]')
      ?.dataset.pageCard;
    setDrag({ from: state.page, over: over ? Number(over) : null });
  };
  const up = () => {
    const state = hold.current;
    if (!state) return;
    window.clearTimeout(state.timer);
    hold.current = null;
    if (drag && drag.over && drag.over !== drag.from) {
      setChosen([]);
      setSelecting(false);
      void pageOps.handleMovePage(drag.from, drag.over);
    }
    setDrag(null);
  };

  const one = chosen.length === 1 ? chosen[0] : null;
  const merge = async () => {
    try {
      const picked = await getPlatform().openFiles({ several: true });
      // Without a picker of its own (only the development server) the field beside the button is used.
      if (picked === 'unsupported' || picked.length === 0) return;
      // Their pages are added to this document: none of them is being opened.
      picked.forEach((f) => opening.done(f));
      const files = await Promise.all(
        picked.map(async (f) => new File([(await readContent(f.bytes)) as BlobPart], f.name))
      );
      picked.forEach((f) => isNativeContent(f.bytes) && void f.bytes.release());
      await pageOps.handleMergeFiles(files);
    } catch (err) {
      console.error('Open dialog error:', err);
      showToast(t.openFailed, 'problem');
    }
  };
  const move1 = (from: number, to: number) => {
    setChosen([to]);
    void pageOps.handleMovePage(from, to);
  };

  // With large letters on a small phone the actions in rows would leave no page to press.
  const { bar, letter, low } = useLowRoom<HTMLDivElement>(`${selecting}`);
  const toolbar = (className: string) => (
    <div role="toolbar" aria-label={t.pagesTitle} className={className}>
      {selecting ? (
        <>
          <TileButton
            icon={RotateCw}
            label={t.rotateRightShort}
            full={t.rotateRight}
            disabled={!chosen.length}
            onClick={() => void batch.rotate(chosen, 90)}
          />
          <TileButton
            icon={RotateCcw}
            label={t.rotateLeftShort}
            full={t.rotateLeft}
            disabled={!chosen.length}
            onClick={() => void batch.rotate(chosen, -90)}
          />
          <TileButton
            icon={Copy}
            label={t.duplicate}
            disabled={!chosen.length}
            onClick={() => void batch.duplicate(chosen)}
          />
          <TileButton
            icon={MoveRight}
            label={t.moveEarlier}
            disabled={!one || one <= 1}
            onClick={() => move1(one!, one! - 1)}
            className="ltr:[&_svg]:-scale-x-100"
          />
          <TileButton
            icon={MoveLeft}
            label={t.moveLater}
            disabled={!one || one >= totalPages}
            onClick={() => move1(one!, one! + 1)}
            className="ltr:[&_svg]:-scale-x-100"
          />
          <TileButton
            icon={SquarePlus}
            label={t.blankAfter}
            disabled={!one}
            onClick={() => void pageOps.handleInsertBlankPage(one!)}
          />
          <TileButton
            icon={Scissors}
            label={t.extractSelected}
            disabled={!chosen.length}
            onClick={() => onExtract(chosen)}
          />
          <TileButton
            icon={Trash2}
            label={t.delete}
            disabled={!chosen.length || chosen.length >= totalPages}
            onClick={() => void batch.remove(chosen)}
            className="text-rose-700 dark:text-rose-300"
          />
          <TileButton
            icon={CheckCheck}
            label={t.selectAll}
            aria-pressed={chosen.length === totalPages}
            onClick={() =>
              setChosen(
                chosen.length === totalPages ? [] : Array.from({ length: totalPages }, (_, i) => i + 1)
              )
            }
          />
        </>
      ) : (
        <>
          <TileButton
            icon={CheckSquare}
            label={t.selectShort}
            full={t.select_}
            onClick={() => setSelecting(true)}
            className="max-w-[120px]"
          />
          <TileButton
            icon={SquarePlus}
            label={t.insertBlank}
            onClick={() => void pageOps.handleInsertBlankPage(totalPages)}
            className="max-w-[120px]"
          />
          <TileButton
            icon={FilePlus2}
            label={t.merge}
            onClick={() => void merge()}
            className="max-w-[120px]"
          />
          {import.meta.env.DEV && (
            <input
              type="file"
              accept="application/pdf"
              multiple
              aria-label={t.merge}
              onChange={(e) => {
                if (e.target.files?.length) void pageOps.handleMergeFiles(e.target.files);
                e.target.value = '';
              }}
            />
          )}
          <TileButton
            icon={RotateCw}
            label={t.rotateAll}
            onClick={() => void pageOps.handleRotateAllPages(90)}
            className="max-w-[120px]"
          />
        </>
      )}
    </div>
  );

  return (
    <div data-bar-column className="h-full flex flex-col min-h-0">
      <header className="shrink-0 dark:bg-[#14161D] flex items-center gap-[8px] px-[4px] py-[4px] pt-[max(4px,var(--safe-top))] border-b border-stone-200 dark:border-white/10 ps-[max(4px,var(--safe-start))] pe-[max(4px,var(--safe-end))]">
        {selecting ? (
          <IconButton icon={X} label={t.cancelSelect} onClick={stopSelecting} />
        ) : (
          <IconButton icon={ArrowLeft} mirrored label={t.done} onClick={onDone} />
        )}
        <FitTitle
          className="text-lg font-extrabold"
          text={busy ?? (selecting ? t.selected(chosen.length) : t.pagesTitle)}
          // How many are chosen is what one needs.
          short={!busy && selecting ? String(chosen.length) : ''}
        />
        <IconButton
          icon={Undo2}
          mirrored
          label={t.undo}
          disabled={!canUndo(session.history)}
          onClick={() => void annotationOps.handleUndo()}
        />
        <IconButton
          icon={Redo2}
          mirrored
          label={t.redo}
          disabled={!canRedo(session.history)}
          onClick={() => void annotationOps.handleRedo()}
        />
      </header>

      <main className="flex-1 min-h-0 overflow-y-auto p-[12px] ps-[max(12px,var(--safe-start))] pe-[max(12px,var(--safe-end))]">
        <ul
          ref={grid}
          className="grid gap-[8px] grid-cols-[repeat(auto-fill,minmax(min(100%,104px),1fr))] sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] select-none"
        >
          {Array.from({ length: totalPages }, (_, i) => {
            const page = i + 1;
            const picture = session.thumbnails[i];
            const isChosen = chosen.includes(page);
            return (
              <li key={page} data-page-card={page}>
                <button
                  type="button"
                  aria-label={t.viewPage(page)}
                  aria-pressed={selecting ? isChosen : undefined}
                  aria-current={currentPage === page ? 'page' : undefined}
                  onPointerDown={down(page)}
                  onPointerMove={move}
                  onPointerUp={up}
                  onPointerCancel={up}
                  onContextMenu={(e) => e.preventDefault()}
                  onClick={() => {
                    if (moved.current) {
                      moved.current = false;
                      return;
                    }
                    if (selecting) toggle(page);
                    else onView(page);
                  }}
                  className={`relative w-full rounded-2xl border-[3px] p-[8px] flex flex-col items-center gap-[4px] bg-white dark:bg-[#14161D] ${
                    isChosen
                      ? 'border-rose-600'
                      : currentPage === page
                        ? 'border-stone-500'
                        : 'border-stone-200 dark:border-white/10'
                  } ${drag?.from === page ? 'opacity-50' : ''} ${drag?.over === page && drag.from !== page ? 'ring-4 ring-rose-600' : ''} ${FOCUS}`}
                >
                  <LazyThumbFrame
                    pageNumber={page}
                    hasThumb={!!picture}
                    requestThumbnail={session.requestThumbnail}
                    cancelThumbnail={session.cancelThumbnail}
                    className="w-full aspect-[3/4] flex items-center justify-center pointer-events-none"
                  >
                    {picture && (
                      <PageThumb
                        pageNumber={page}
                        src={picture}
                        alt=""
                        draggable={false}
                        className="max-w-full max-h-full shadow border border-stone-200"
                      />
                    )}
                  </LazyThumbFrame>
                  <span aria-hidden="true" className="text-sm font-extrabold tabular-nums">
                    {page}
                  </span>
                  {isChosen && (
                    <CheckSquare
                      aria-hidden="true"
                      className="absolute top-[6px] end-[6px] w-6 h-6 text-rose-600 bg-white rounded"
                    />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </main>

      <section aria-label={t.pagesTitle} className="contents">
        <div
          ref={bar}
          className="shrink-0 dark:bg-[#14161D] p-[8px] pb-[max(8px,var(--safe-bottom))] ps-[max(8px,var(--safe-start))] pe-[max(8px,var(--safe-end))] border-t border-stone-200 dark:border-white/10"
        >
          <div ref={letter} aria-hidden="true" className="absolute w-[1rem] h-0" />
          {low ? (
            <SidewaysRow>{toolbar('flex gap-[8px] [&>*]:shrink-0')}</SidewaysRow>
          ) : (
            toolbar('flex flex-wrap justify-center gap-[8px]')
          )}
        </div>
      </section>
    </div>
  );
}

export default PagesScreen;
