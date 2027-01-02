/** A document: the page fills the screen; the bars above and below it come and go with a tap. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Highlighter,
  Lock,
  MessageSquare,
  MoreVertical,
  PenTool,
  Redo2,
  Save,
  Search,
  Share2,
  Strikethrough,
  Underline,
  Undo2,
  Wrench,
  LayoutGrid,
  ArrowLeft,
  type LucideIcon,
} from 'lucide-react';
import { PdfPageWorkspace, pageMenuPayload, type PageTouchOptions } from '../components/PdfPageWorkspace';
import { canRedo, canUndo } from '../state/history';
import { uiActions, useUiStore } from '../state/uiStore';
import type { DocumentSession } from '../hooks/useDocumentSession';
import type { useAnnotationActions } from '../hooks/useAnnotationActions';
import type { useContextMenus } from '../hooks/useContextMenus';
import type { usePageOperations } from '../hooks/usePageOperations';
import { closeAllSheets, openSheet, styleOfTool, useMobileStore, type Strip } from './mobileStore';
import { DRAWING_TOOLS, useGestures } from './useGestures';
import { useLayer } from './back';
import { useKeyboardUp, useShortLayout, useWideLayout } from './useLayout';
import { EditBars } from './EditBars';
import { FitTitle } from './FitTitle';
import { MarkBar } from './MarkBar';
import { SearchRow } from './SearchRow';
import { useLowRoom } from './useLowRoom';
import { PageStrip } from './PageStrip';
import { FOCUS, IconButton, TileButton } from './ui';
import { useOpening } from './useOpening';
import { useStrings } from './strings';

const DEFAULT_COLOR = '#1d4ed8';

export interface ReaderProps {
  session: DocumentSession;
  annotationOps: ReturnType<typeof useAnnotationActions>;
  pageOps: ReturnType<typeof usePageOperations>;
  contextMenus: ReturnType<typeof useContextMenus>;
  onBack: () => void;
  /** "Saving…" or "Preparing…" while the app is at it; into a cloud it can take a minute and more. */
  busy: string | null;
  onSave: () => void;
  onShare: () => void;
  /** Left out where the system gives no pictures. */
  onPickImage?: () => void;
}

/** Each with its short word for the bar: the words of the computer's menu run into each other there. */
const SELECTION: Record<string, { icon: LucideIcon; word: 'copy' | 'highlight' | 'underline' | 'strike' }> = {
  'copy-selection': { icon: Copy, word: 'copy' },
  'highlight-selection': { icon: Highlighter, word: 'highlight' },
  'underline-selection': { icon: Underline, word: 'underline' },
  'strike-selection': { icon: Strikethrough, word: 'strike' },
};

export function ReaderScreen({
  session,
  annotationOps,
  contextMenus,
  onBack,
  busy,
  onSave,
  onShare,
  onPickImage,
}: ReaderProps) {
  const t = useStrings();
  const opening = useOpening();
  const lang = useUiStore((s) => s.lang);
  const activeTab = useUiStore((s) => s.activeTab);
  const activeTool = useUiStore((s) => s.activeTool);
  const pageViewMode = useUiStore((s) => s.pageViewMode);
  const isViewOnlyLocked = useUiStore((s) => s.isViewOnlyLocked);
  const showSearchBar = useUiStore((s) => s.showSearchBar);
  const nightPaperMode = useUiStore((s) => s.nightPaperMode);
  const highlightFormFields = useUiStore((s) => s.highlightFormFields);
  const barsHidden = useMobileStore((s) => s.barsHidden);
  const strip = useMobileStore((s) => s.strip);
  const thumbsOpen = useMobileStore((s) => s.thumbsOpen);
  const sheetCount = useMobileStore((s) => s.sheets.length);
  useMobileStore((s) => s.styles);
  const wide = useWideLayout();
  const short = useShortLayout();
  const keyboardUp = useKeyboardUp();

  const { pdfDoc, currentPage, totalPages, annotations, selectedAnnotationId, setSelectedAnnotationId } =
    session;
  const editing = activeTab === 'edit' && !isViewOnlyLocked;
  const tool = editing ? activeTool : 'hand';
  const drawing = editing && DRAWING_TOOLS.has(activeTool);
  const unsaved = session.unsavedTabIds.has(session.activeDocId);
  // "Saved" only for what was written from here: a file that was just opened may be kept nowhere.
  const savedHere = session.openDocs.find((d) => d.id === session.activeDocId)?.savedHere;
  const selected = editing ? annotations.find((a) => a.id === selectedAnnotationId) : undefined;
  const area = session.mainViewportRef;
  const hidden = barsHidden && !editing && !showSearchBar;

  const done = useCallback(() => {
    setSelectedAnnotationId(null);
    uiActions.setActiveTab('read');
    uiActions.setActiveTool('select');
  }, [setSelectedAnnotationId]);
  const startEditing = (which: Strip) => {
    useMobileStore.setState({ strip: which, barsHidden: false });
    uiActions.setActiveTab('edit');
    uiActions.setActiveTool(which === 'comment' ? 'highlight' : 'text');
  };

  useLayer(editing, 'edit', done);
  useLayer(showSearchBar, 'search', () => uiActions.setShowSearchBar(false));
  useLayer(Boolean(selected), 'mark', () => setSelectedAnnotationId(null));
  useLayer(hidden, 'bars', () => useMobileStore.setState({ barsHidden: false }));

  // The bars take room from the page: the words that were being read stay where they are.
  const topBar = useRef<HTMLDivElement | null>(null);
  const topHeight = useRef(0);
  useLayoutEffect(() => {
    const viewport = area.current;
    if (!viewport) return;
    if (hidden) viewport.scrollTop -= topHeight.current;
    else {
      const height = topBar.current?.offsetHeight ?? 0;
      if (topHeight.current) viewport.scrollTop += height;
      topHeight.current = height;
    }
  }, [hidden, area]);

  // An automatic zoom follows the room that the page has, also when the side panel or the page pictures change it.
  const { zoomMode, fitWidth, fitPage } = session;
  const fit = useRef({ zoomMode, fitWidth, fitPage });
  fit.current = { zoomMode, fitWidth, fitPage };
  useEffect(() => {
    const viewport = area.current;
    if (!viewport) return;
    let width = viewport.clientWidth;
    const watcher = new ResizeObserver(() => {
      if (viewport.clientWidth === width) return;
      width = viewport.clientWidth;
      if (fit.current.zoomMode === 'width') fit.current.fitWidth();
      else if (fit.current.zoomMode === 'page') fit.current.fitPage();
    });
    watcher.observe(viewport);
    return () => watcher.disconnect();
  }, [area]);

  // The tapped place stays under the finger.
  const doubleTap = (x: number, y: number) => {
    session.zoomAbout.current = { x, y, at: performance.now() };
    if (session.zoomMode === 'custom') session.fitWidth();
    else session.zoomBy(session.scale);
  };

  const askAbout = (x: number, y: number, target: Element) => {
    const sheet = target.closest<HTMLElement>('[data-page-number]');
    if (!sheet) return;
    contextMenus.openPageContextMenu(pageMenuPayload(sheet, Number(sheet.dataset.pageNumber), x, y));
    openSheet('context');
  };

  useGestures({
    area,
    drawing,
    reading: !editing,
    onTap: () => useMobileStore.setState((s) => ({ barsHidden: !s.barsHidden })),
    onDoubleTap: doubleTap,
    onFlick: pageViewMode === 'continuous' ? null : (d) => session.jumpToPage(currentPage + d),
    onLongPress: askAbout,
  });

  // Words that are selected: what can be done with them is offered above the bottom bar.
  const [hasSelection, setHasSelection] = useState(false);
  const menu = useRef(contextMenus);
  menu.current = contextMenus;
  useEffect(() => {
    let timer = 0;
    const onChange = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const viewport = area.current;
        const selection = window.getSelection();
        const node = selection?.anchorNode;
        const sheet = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>(
          '[data-page-number]'
        );
        if (!selection || selection.isCollapsed || !sheet || !viewport?.contains(sheet)) {
          setHasSelection(false);
          return;
        }
        const box = selection.getRangeAt(0).getBoundingClientRect();
        menu.current.openPageContextMenu(
          pageMenuPayload(sheet, Number(sheet.dataset.pageNumber), box.left, box.top)
        );
        setHasSelection(true);
      }, 250);
    };
    document.addEventListener('selectionchange', onChange);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('selectionchange', onChange);
    };
  }, [area]);
  const selectionItems = hasSelection
    ? (contextMenus.contextMenu?.items.filter((i) => i.id.endsWith('-selection')) ?? [])
    : [];

  // With large letters on a small phone the bar would leave no room for the word that was found.
  const counting = showSearchBar && session.searchQuery.trim() !== '';
  const { bar, letter, low } = useLowRoom<HTMLElement>(
    `${showSearchBar} ${counting} ${editing || hidden || selectionItems.length > 0 || keyboardUp}`,
    short
  );

  const touch = useMemo<PageTouchOptions>(
    () => ({
      lockMarks: !editing,
      onEditText: (id) => openSheet('text', id),
      onChooseMark: (id) => {
        uiActions.setActiveTool('select');
        setSelectedAnnotationId(id);
      },
      toolStyle: styleOfTool,
    }),
    [editing, setSelectedAnnotationId]
  );

  const chooseTool = (next: typeof activeTool) => {
    closeAllSheets();
    setSelectedAnnotationId(null);
    uiActions.setActiveTool(next);
  };

  // The page number is in the way of the words: in the continuous view it is there while the pages move.
  const [chipShown, setChipShown] = useState(true);
  useEffect(() => {
    const viewport = area.current;
    let timer = 0;
    const show = () => {
      setChipShown(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setChipShown(false), 2000);
    };
    show();
    viewport?.addEventListener('scroll', show, { passive: true });
    return () => {
      window.clearTimeout(timer);
      viewport?.removeEventListener('scroll', show);
    };
  }, [area, hidden, pageViewMode, currentPage]);
  const chipFaded = !chipShown && pageViewMode === 'continuous';

  // The one who draws with the pen or the highlighter goes on drawing; other shapes are chosen once drawn.
  const keepsTool = activeTool === 'pen' || activeTool === 'highlight';
  if (!pdfDoc) return null;

  const documents = session.openDocs.length;
  const stateWords =
    busy ?? (opening !== null ? t.opening : unsaved ? t.unsaved : savedHere ? t.saved : t.noChanges);
  /** What the head says, whole, to a screen reader. */
  const headName = `${session.fileName.replace(/\.pdf$/i, '')}${t.comma}${stateWords}${documents > 1 ? t.documents(documents) : t.documentMenu}`;
  const pageStrip = wide && thumbsOpen && !hidden && (sheetCount === 0 || window.innerWidth >= 900);
  const toolsBeside = short && sheetCount === 0 && (editing || (!hidden && selectionItems.length === 0));
  return (
    <div data-bar-column className={`h-full flex min-h-0 ${short ? 'flex-row' : 'flex-col'}`}>
      <div ref={letter} aria-hidden="true" className="absolute w-[1rem] h-0" />
      {/* What stands at the edge of the screen leaves the room for the system's bar there; its neighbour does not. */}
      <div className={`flex-1 min-w-0 min-h-0 flex flex-col ${toolsBeside ? '[--safe-end:0px]' : ''}`}>
        {!hidden && (
          <header
            ref={topBar}
            className="shrink-0 border-b border-stone-200 dark:border-white/10 bg-[#FAF9F6] dark:bg-[#14161D] pt-[var(--safe-top)] ps-[var(--safe-start)] pe-[var(--safe-end)]"
          >
            {showSearchBar ? (
              <SearchRow session={session} onClose={() => uiActions.setShowSearchBar(false)} />
            ) : editing ? (
              <div className="flex items-center gap-[8px] px-[8px] py-[4px]">
                <button
                  type="button"
                  onClick={done}
                  className={`shrink-0 min-h-[48px] min-w-[64px] rounded-full flex items-center justify-center ${FOCUS}`}
                >
                  <span className="rounded-full bg-rose-700 text-white font-extrabold px-[16px] py-[6px]">
                    {t.done}
                  </span>
                </button>
                <FitTitle className="text-center font-bold" text={busy ?? t.editing} />
                <IconButton
                  icon={Undo2}
                  label={t.undo}
                  mirrored
                  disabled={!canUndo(session.history)}
                  onClick={() => void annotationOps.handleUndo()}
                />
                <IconButton
                  icon={Redo2}
                  label={t.redo}
                  mirrored
                  disabled={!canRedo(session.history)}
                  onClick={() => void annotationOps.handleRedo()}
                />
              </div>
            ) : (
              <div className="flex items-center gap-[8px] px-[4px] py-[4px]">
                <IconButton icon={ArrowLeft} mirrored label={t.back} onClick={onBack} />
                {/* Named outright: Android's web view went on saying "no changes" of the heading after a save. */}
                <h1 aria-label={headName} className="flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => openSheet('documents')}
                    className={`w-full min-h-[48px] rounded-xl flex items-center gap-[8px] px-[4px] text-start ${FOCUS}`}
                  >
                    <span className="min-w-0 flex-1">
                      {/* As wide as the name: it then begins where the line below begins, in either script. */}
                      <span
                        dir="auto"
                        data-may-shorten
                        className="block w-fit max-w-full font-extrabold truncate"
                      >
                        <span data-testid="document-name">{session.fileName.replace(/\.pdf$/i, '')}</span>
                        {/* The commas are for screen readers: in the line's own text, so no space comes before them. */}
                        <span className="text-[0px]">{t.comma.trim()}</span>
                      </span>
                      <span
                        className={`block text-xs font-bold ${unsaved ? 'text-rose-700 dark:text-rose-300' : 'text-stone-600 dark:text-stone-400'}`}
                      >
                        <span data-testid="save-state">{stateWords}</span>
                        <span className="text-[0px]">
                          {documents > 1 ? t.documents(documents) : t.documentMenu}
                        </span>
                      </span>
                    </span>
                    {documents > 1 && (
                      <>
                        <span
                          data-testid="document-count"
                          aria-hidden="true"
                          className="shrink-0 min-w-[20px] h-[20px] rounded border-2 border-current text-[11px] font-extrabold flex items-center justify-center"
                        >
                          {documents}
                        </span>
                        <ChevronDown aria-hidden="true" className="w-4 h-4 shrink-0 -ms-[6px]" />
                      </>
                    )}
                  </button>
                </h1>
                <IconButton icon={Search} label={t.search} onClick={() => uiActions.setShowSearchBar(true)} />
                <IconButton icon={Share2} label={t.share} onClick={onShare} />
                <IconButton icon={MoreVertical} label={t.more} onClick={() => openSheet('more')} />
              </div>
            )}
          </header>
        )}

        <div className="flex-1 min-h-0 flex relative">
          {pageStrip && <PageStrip session={session} />}
          <main
            className={`flex-1 min-w-0 flex ps-[var(--safe-start)] pe-[var(--safe-end)] bg-stone-200/75 dark:bg-[#0B0C0F] ${pageStrip ? '[--safe-start:0px]' : ''}`}
          >
            <div className="flex-1 min-w-0 relative flex flex-col">
              <div
                ref={area as React.RefObject<HTMLDivElement>}
                tabIndex={0}
                role="region"
                aria-label={t.viewport}
                dir="ltr"
                data-testid="reading-area"
                className="flex-1 min-h-0 overflow-auto relative focus:outline-none"
                // Page by page, a page that fits the width is not pushed sideways by the browser: that flick turns it.
                style={{
                  touchAction: drawing
                    ? 'none'
                    : pageViewMode !== 'continuous' && session.zoomMode !== 'custom'
                      ? 'pan-y'
                      : 'pan-x pan-y',
                }}
              >
                {/* As wide as the widest page, so that a zoomed page can be reached to both of its edges. */}
                <div className="w-max min-w-full min-h-full flex flex-col">
                  <PdfPageWorkspace
                    pdfDoc={pdfDoc}
                    scrollContainerRef={area}
                    currentPage={currentPage}
                    totalPages={totalPages}
                    pageViewMode={pageViewMode}
                    scrollToPageSignal={session.scrollToPageSignal}
                    onPageVisibleInScroll={session.setCurrentPage}
                    onJumpToPage={session.jumpToPage}
                    scale={session.scale}
                    pageWidths={session.pageWidths}
                    zoomAbout={session.zoomAbout}
                    nightPaperMode={nightPaperMode}
                    activeTool={tool}
                    onResetToolToSelect={() => {
                      if (!keepsTool) uiActions.setActiveTool('select');
                    }}
                    annotations={annotations}
                    formFields={session.formFields}
                    highlightFormFields={highlightFormFields}
                    isViewOnlyLocked={isViewOnlyLocked}
                    onUpdateFormField={annotationOps.handleUpdateFormField}
                    selectedAnnotationId={editing ? selectedAnnotationId : null}
                    onSelectAnnotation={(id) => {
                      if (editing && !(id && keepsTool)) setSelectedAnnotationId(id);
                    }}
                    onAddAnnotation={annotationOps.handleAddAnnotation}
                    onUpdateAnnotation={annotationOps.handleUpdateAnnotation}
                    onDeleteAnnotation={annotationOps.handleDeleteAnnotation}
                    onDuplicateAnnotation={annotationOps.handleDuplicateAnnotation}
                    watermark={session.watermark}
                    pageNumbers={session.pageNumbers}
                    defaultColor={DEFAULT_COLOR}
                    // Closing the search ends it on the page; what was typed is there when it is opened again.
                    searchQuery={showSearchBar ? session.searchQuery : ''}
                    activeSearchMatch={showSearchBar ? session.activeSearchMatch : null}
                    onPageContextMenu={(payload) => {
                      contextMenus.openPageContextMenu(payload);
                      if (!payload.selectedText) openSheet('context');
                    }}
                    lang={lang}
                    touch={touch}
                  />
                </div>
              </div>

              {selected && sheetCount === 0 && (
                <MarkBar
                  area={area}
                  mark={selected}
                  onUpdate={annotationOps.handleUpdateAnnotation}
                  onDuplicate={annotationOps.handleDuplicateAnnotation}
                  onDelete={annotationOps.handleDeleteAnnotation}
                />
              )}

              {!hidden && !editing && selectionItems.length === 0 && (
                <div
                  className="absolute bottom-[8px] start-[8px] z-20 flex items-center gap-[8px]"
                  dir={lang === 'ar' ? 'rtl' : 'ltr'}
                >
                  {pageViewMode !== 'continuous' && (
                    <IconButton
                      icon={ChevronLeft}
                      mirrored
                      label={t.prevPage}
                      disabled={currentPage <= 1}
                      onClick={() => session.jumpToPage(currentPage - 1)}
                      className="bg-stone-900/85 text-white"
                    />
                  )}
                  <button
                    type="button"
                    data-testid="page-chip"
                    aria-label={t.pageChip(currentPage, totalPages)}
                    onClick={() => openSheet('goto')}
                    className={`min-w-[64px] min-h-[48px] rounded-full bg-stone-900/85 text-white px-[14px] text-sm font-extrabold tabular-nums transition-opacity duration-300 ${
                      chipFaded ? 'opacity-0 pointer-events-none focus-visible:opacity-100' : ''
                    } ${FOCUS}`}
                  >
                    <span dir="ltr">
                      {currentPage} / {totalPages}
                    </span>
                  </button>
                  {pageViewMode !== 'continuous' && (
                    <IconButton
                      icon={ChevronRight}
                      mirrored
                      label={t.nextPage}
                      disabled={currentPage >= totalPages}
                      onClick={() => session.jumpToPage(currentPage + 1)}
                      className="bg-stone-900/85 text-white"
                    />
                  )}
                  {isViewOnlyLocked && (
                    <Lock
                      role="img"
                      aria-label={t.lock}
                      className="w-6 h-6 text-stone-700 dark:text-stone-200"
                    />
                  )}
                </div>
              )}
            </div>
          </main>
        </div>

        {selectionItems.length > 0 && (
          <section aria-label={t.selectionActions} className="contents">
            <div
              role="toolbar"
              aria-label={t.selectionActions}
              onPointerDown={(e) => e.preventDefault()}
              className="shrink-0 dark:bg-[#14161D] flex flex-wrap justify-center gap-[8px] p-[8px] pb-[max(8px,var(--safe-bottom))] ps-[max(8px,var(--safe-start))] pe-[max(8px,var(--safe-end))] border-t border-stone-200 dark:border-white/10"
            >
              {selectionItems.map((item) => {
                const known = SELECTION[item.id];
                const word = known ? t.selectedShort[known.word] : item.label;
                return (
                  <TileButton
                    key={item.id}
                    icon={known?.icon ?? Copy}
                    label={word}
                    // The long name is read out only where it holds the word that is seen.
                    full={item.label.split(' ').includes(word) ? item.label : undefined}
                    onClick={() => {
                      item.onSelect();
                      window.getSelection()?.removeAllRanges();
                      setHasSelection(false);
                      contextMenus.closeContextMenu();
                    }}
                    className="max-w-[120px]"
                  />
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* On a phone on its side a sheet takes the tools' place while it is open: the page stays wide enough to judge. */}
      {/* Nor do the tools stand on the keyboard while something is typed: none of them belongs to the typing. */}
      <div className={(short && sheetCount > 0) || (!short && keyboardUp) ? 'hidden' : 'contents'}>
        {editing ? (
          <EditBars
            side={short}
            strip={strip}
            activeTool={activeTool}
            onTool={chooseTool}
            onQuickInsert={annotationOps.handleQuickInsertSymbolOrDate}
            onPickImage={onPickImage}
          />
        ) : (
          !hidden &&
          selectionItems.length === 0 && (
            <nav
              ref={bar}
              aria-label={t.toolStrip}
              className={`shrink-0 ${low && showSearchBar ? 'hidden' : 'flex'} gap-[8px] justify-center bg-[#FAF9F6] dark:bg-[#14161D] border-stone-200 dark:border-white/10 pe-[max(8px,var(--safe-end))] pb-[max(4px,var(--safe-bottom))] ${
                short
                  ? 'flex-col items-stretch w-[96px] box-content border-s ps-[8px] pt-[max(4px,var(--safe-top))] overflow-y-auto [&>button]:flex-none [&>button]:basis-auto [&>button]:max-w-none'
                  : 'flex-wrap border-t ps-[max(8px,var(--safe-start))] pt-[4px]'
              }`}
            >
              <TileButton
                icon={MessageSquare}
                label={t.comment}
                disabled={isViewOnlyLocked}
                onClick={() => startEditing('comment')}
                className="max-w-[120px]"
              />
              <TileButton
                icon={PenTool}
                label={t.signShort}
                full={t.fillSign}
                disabled={isViewOnlyLocked}
                onClick={() => startEditing('fill')}
                className="max-w-[120px]"
              />
              <TileButton
                icon={LayoutGrid}
                label={t.pagesEntry}
                disabled={isViewOnlyLocked}
                onClick={() => uiActions.setActiveTab('pages')}
                className="max-w-[120px]"
              />
              <TileButton
                icon={Wrench}
                label={t.tools}
                onClick={() => openSheet('tools')}
                className="max-w-[120px]"
              />
              {/* Filled while there is something to save. */}
              <TileButton
                icon={Save}
                label={t.save}
                full={t.save}
                data-unsaved={unsaved}
                badge={unsaved}
                badgeLabel={t.unsaved}
                onClick={onSave}
                className={`max-w-[120px] ${unsaved ? '!bg-rose-700 !text-white' : 'text-stone-600 dark:text-stone-400'}`}
              />
            </nav>
          )
        )}
      </div>
    </div>
  );
}
