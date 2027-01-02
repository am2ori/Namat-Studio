/**
 * The interface of the phone and tablet apps: the same hooks as the desktop, with screens made for a finger.
 * The files screen, a document, its pages; sheets and dialogs over them.
 */
import { lazy, Suspense, useEffect, useRef } from 'react';
import { useDocumentSession } from '../hooks/useDocumentSession';
import { useAnnotationActions } from '../hooks/useAnnotationActions';
import { useSaveActions } from '../hooks/useSaveActions';
import { usePageOperations } from '../hooks/usePageOperations';
import { useCloseActions } from '../hooks/useCloseActions';
import { useContextMenus } from '../hooks/useContextMenus';
import { useAppActions } from '../hooks/useAppActions';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { useUiEffects } from '../state/useUiEffects';
import { showToast, uiActions, useUiStore } from '../state/uiStore';
import { closeAllSheets, useMobileStore } from './mobileStore';
import { closeTopmost, useLayer, watchCanGoBack } from './back';
import { getPlatform } from '../platform';
import { useShortLayout, useWideLayout, watchKeyboard } from './useLayout';
import { FilesScreen } from './FilesScreen';
import { ReaderScreen } from './ReaderScreen';
import { SheetsHost } from './SheetsHost';
import { ConfirmHost, PasswordDialog, PrintDialog } from './Dialogs';
import { Toast } from './Toast';
import { ThumbEdits } from '../components/PageThumb';
import { OpeningAnnouncement } from './OpeningAnnouncement';
import { useStrings } from './strings';
import { useLargeFileNotice } from './useLargeFileNotice';
import { keepChoices } from './keptChoices';

const PagesScreen = lazy(() => import('./PagesScreen'));
const Presentation = lazy(() => import('./Presentation'));

const THEME_KEY = 'namat_mobile_theme';

export function MobileApp() {
  useUiEffects();
  const t = useStrings();
  const lang = useUiStore((s) => s.lang);
  const isHomeShown = useUiStore((s) => s.isHomeShown);
  const activeTab = useUiStore((s) => s.activeTab);
  const isViewOnlyLocked = useUiStore((s) => s.isViewOnlyLocked);
  const presenting = useMobileStore((s) => s.presenting);
  // A sheet that stands beside the screen stands at its edge, where the system's bar may be.
  const wide = useWideLayout();
  const short = useShortLayout();
  const sheetBeside = useMobileStore((s) => s.sheets.length > 0) && (wide || short);

  // The appearance starts as the system's, and then stays as chosen.
  useEffect(() => {
    const saved = localStorage.getItem(THEME_KEY);
    uiActions.setDarkMode(saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
    return useUiStore.subscribe((state, before) => {
      if (state.darkMode !== before.darkMode)
        localStorage.setItem(THEME_KEY, state.darkMode ? 'dark' : 'light');
    });
  }, []);
  // After the look the page starts with is set, so that only what is chosen is kept.
  useEffect(() => {
    const shell = getPlatform().mobile;
    return shell && keepChoices(shell);
  }, []);
  useEffect(watchKeyboard, []);
  useEffect(() => {
    const shell = getPlatform().mobile;
    if (!shell) return;
    const stopBack = shell.onBack(() => void closeTopmost());
    const stopWatching = watchCanGoBack((can) => shell.setCanGoBack(can));
    return () => {
      stopWatching();
      stopBack();
    };
  }, []);

  const session = useDocumentSession();
  const imageInput = useRef<HTMLInputElement | null>(null);
  const annotationOps = useAnnotationActions({ session, lang });
  const saveOps = useSaveActions({ session, lang });
  const pageOps = usePageOperations({ session, lang, recordHistory: annotationOps.recordHistory });
  const closeOps = useCloseActions({ session, saveTabBeforeClosing: saveOps.saveTabBeforeClosing, lang });
  useLargeFileNotice(session);
  const contextMenus = useContextMenus({ lang, isViewOnlyLocked, session, annotationOps, pageOps, closeOps });
  const { runShortcut } = useAppActions({
    session,
    annotationOps,
    saveOps,
    pageOps,
    closeOps,
    imageUploadInputRef: imageInput,
  });

  // A document that arrives from another app while one is edited is shown as it is, to be read: editing was of the
  // other one, which keeps what was typed and drawn.
  const shownDoc = useRef('');
  useEffect(() => {
    const before = shownDoc.current;
    shownDoc.current = session.activeDocId;
    if (!before || before === session.activeDocId) return;
    uiActions.setActiveTab('read');
    uiActions.setActiveTool('select');
  }, [session.activeDocId]);

  const hasDocument = Boolean(session.pdfDoc);
  const reading = hasDocument && !isHomeShown;
  const showPages = reading && activeTab === 'pages' && !isViewOnlyLocked;

  const toFiles = () => {
    closeAllSheets();
    useMobileStore.setState({ barsHidden: false });
    uiActions.setActiveTab('read');
    uiActions.setActiveTool('select');
    uiActions.setShowSearchBar(false);
    uiActions.setIsHomeShown(true);
  };
  // Going back from a document only leaves it: it stays open, with everything that was done to it.
  useLayer(reading, 'document', toFiles);

  // A keyboard keeps its shortcuts; Escape does what going back does.
  useKeyboardShortcuts({
    context: {
      lang,
      hasDocument: reading,
      homeOverDocument: isHomeShown && hasDocument,
      ownWindow: false,
      currentPage: session.currentPage,
      totalPages: session.totalPages,
      hasSelectedAnnotation: !!session.selectedAnnotationId,
    },
    paused: presenting,
    zoomByWheel: (delta, about) => {
      if (!reading) return;
      session.zoomAbout.current = about;
      session.zoomBy(delta);
    },
    run: runShortcut,
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) closeTopmost();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Pictures come from the system's picker; where there is none, they are not offered.
  const canPickImage = Boolean(getPlatform().mobile) || import.meta.env.DEV;
  const pickImage = async () => {
    const shell = getPlatform().mobile;
    if (!shell) return imageInput.current?.click(); // the development server
    try {
      const picture = await shell.pickImage();
      if (picture) await annotationOps.insertPicture(new Blob([picture.bytes]));
    } catch (err) {
      console.error('Picture picker:', err);
      showToast(t.pictureFailed, 'problem');
    }
  };

  // Where a save went is said in the words of a phone.
  const save = async () => {
    const result = await saveOps.handleSaveOverwriteOriginal();
    if (!result) return;
    const name = result.name || session.fileName;
    showToast(
      result.how === 'overwrite'
        ? t.savedInPlace(name)
        : result.how === 'picker'
          ? t.savedAsName(name)
          : t.savedDownload(name)
    );
  };

  // What the app is busy with, in the words of the document's bar: only a save says "saving".
  const busy = saveOps.isSaving ? t.saving : saveOps.isExporting ? t.preparing : null;

  const unsavedIds = new Set(
    session.openDocs
      .filter((d) => session.unsavedTabIds.has(d.id))
      .map((d) => session.recentIdOfTab?.(d.id) ?? '')
  );

  const { pdfDoc, annotations, formFields, watermark, pageNumbers } = session;
  return (
    <ThumbEdits
      pdfDoc={pdfDoc}
      annotations={annotations}
      formFields={formFields}
      watermark={watermark}
      pageNumbers={pageNumbers}
    >
      <div
        translate="no"
        className="notranslate relative flex h-[100dvh] w-full overflow-hidden bg-[#FAF9F6] dark:bg-[#0B0C0F] text-[#111216] dark:text-stone-100 select-none"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (e.dataTransfer.files.length) void session.handleOpenFilesIntoTabs(e.dataTransfer.files);
        }}
      >
        {/* Only the development server has file fields; the apps use the system's own pickers. */}
        {import.meta.env.DEV && (
          <>
            <input
              ref={imageInput}
              type="file"
              accept="image/*"
              onChange={annotationOps.handleUploadImageAnnotation}
              className="hidden"
            />
            <input
              ref={session.newTabFileInputRef}
              type="file"
              accept="application/pdf"
              multiple
              onChange={(e) => {
                if (e.target.files?.length) void session.handleOpenFilesIntoTabs(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
          </>
        )}

        <div className={`relative flex-1 min-w-0 h-full ${sheetBeside ? '[--safe-end:0px]' : ''}`}>
          {/* The document stays in place under the other screens, so that it comes back as it was left. */}
          {hasDocument && (
            <div className={`absolute inset-0 ${reading && !showPages ? '' : 'invisible'}`}>
              <ReaderScreen
                session={session}
                annotationOps={annotationOps}
                pageOps={pageOps}
                contextMenus={contextMenus}
                onBack={toFiles}
                busy={busy}
                onSave={() => void save()}
                onShare={() => void saveOps.handleSharePdf()}
                onPickImage={canPickImage ? () => void pickImage() : undefined}
              />
            </div>
          )}
          {showPages && (
            <div className="absolute inset-0 bg-[#FAF9F6] dark:bg-[#0B0C0F]">
              <Suspense fallback={null}>
                <PagesScreen
                  session={session}
                  pageOps={pageOps}
                  annotationOps={annotationOps}
                  onExtract={(pages) => void saveOps.handleExtractPages(pages)}
                  onView={(page) => {
                    uiActions.setActiveTab('read');
                    session.jumpToPage(page);
                  }}
                  onDone={() => uiActions.setActiveTab('read')}
                  busy={busy}
                />
              </Suspense>
            </div>
          )}
          {!reading && (
            <div className="absolute inset-0">
              <FilesScreen
                recentFiles={session.recentFiles}
                unsavedIds={unsavedIds}
                onOpen={() => void session.handleTriggerOpenFilePicker()}
                onNew={() => void session.handleCreateBlankPdf()}
                onOpenRecent={(file) => void session.handleOpenRecentFile(file)}
              />
            </div>
          )}
          {/* In the screen's own column: a panel beside the screen is not covered. */}
          <Toast session={session} />
        </div>

        {/* There before it has something to say, so that screen readers hear it. */}
        <p role="status" data-testid="saving-announcement" className="sr-only !m-0 top-0 left-0">
          {busy ?? ''}
        </p>
        <OpeningAnnouncement />

        <SheetsHost
          session={session}
          annotationOps={annotationOps}
          pageOps={pageOps}
          saveOps={saveOps}
          closeOps={closeOps}
          contextMenus={contextMenus}
        />
        {presenting && reading && (
          <Suspense fallback={null}>
            <Presentation session={session} />
          </Suspense>
        )}
        <PasswordDialog session={session} />
        <PrintDialog />
        <ConfirmHost />
      </div>
    </ThumbEdits>
  );
}
