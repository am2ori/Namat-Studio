import type * as pdfjsLib from 'pdfjs-dist';
import { lazyModal } from './lazyModal';
import { triggerNativeInstall, uiActions, useUiStore } from '../state/uiStore';
import type { DocumentSession } from '../hooks/useDocumentSession';
import type { useAnnotationActions } from '../hooks/useAnnotationActions';

// Heavy dialogs are downloaded on first use (they are precached by the service worker, so they also
// work offline).
const SignatureModal = lazyModal(() => import('./SignatureModal'));
const StampModal = lazyModal(() => import('./StampModal'));
const InstallAppModal = lazyModal(() => import('./InstallAppModal'));
const PageTextModal = lazyModal(() => import('./PageTextModal'));
const PresentationModeModal = lazyModal(() => import('./PresentationModeModal'));
const AboutVersionModal = lazyModal(() => import('./AboutVersionModal'));
const PasswordModal = lazyModal(() => import('./PasswordModal'));
const PrintProgressDialog = lazyModal(() => import('./PrintProgressDialog'));

const closePresentation = () => uiActions.setIsPresentationOpen(false);

interface ModalsHostProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  session: DocumentSession;
  insertGraphicOnCurrentPage: ReturnType<typeof useAnnotationActions>['insertGraphicOnCurrentPage'];
}

/** Every dialog of the app; each one opens from the UI store and loads its code the first time it opens. */
export function ModalsHost({ pdfDoc, session, insertGraphicOnCurrentPage }: ModalsHostProps) {
  const lang = useUiStore((s) => s.lang);
  const isPresentationOpen = useUiStore((s) => s.isPresentationOpen);
  const isAboutModalOpen = useUiStore((s) => s.isAboutModalOpen);
  const isSignatureModalOpen = useUiStore((s) => s.isSignatureModalOpen);
  const isStampModalOpen = useUiStore((s) => s.isStampModalOpen);
  const isInstallModalOpen = useUiStore((s) => s.isInstallModalOpen);
  const isPageTextModalOpen = useUiStore((s) => s.isPageTextModalOpen);
  const deferredInstallPrompt = useUiStore((s) => s.deferredInstallPrompt);
  const isOffline = useUiStore((s) => s.isOffline);
  const isPreparingPrint = useUiStore((s) => s.printProgress !== null);
  const {
    setIsAboutModalOpen,
    setIsSignatureModalOpen,
    setIsStampModalOpen,
    setIsInstallModalOpen,
    setIsPageTextModalOpen,
  } = uiActions;
  const { currentPage, totalPages, pagesTextMap, passwordPrompt } = session;

  return (
    <>
      {pdfDoc && (
        <PresentationModeModal
          isOpen={isPresentationOpen}
          onClose={closePresentation}
          pdfDoc={pdfDoc}
          currentPage={currentPage}
          totalPages={totalPages}
          onChangePage={session.jumpToPage}
          annotations={session.annotations}
          formFields={session.formFields}
          watermark={session.watermark}
          pageNumbers={session.pageNumbers}
          thumbnails={session.thumbnails}
          requestThumbnail={session.requestThumbnail}
          cancelThumbnail={session.cancelThumbnail}
          lang={lang}
        />
      )}

      <SignatureModal
        isOpen={isSignatureModalOpen}
        onClose={() => setIsSignatureModalOpen(false)}
        onSelectSignature={(dataUrl) => insertGraphicOnCurrentPage('signature', dataUrl, 0.3, 0.11)}
        lang={lang}
      />

      <StampModal
        isOpen={isStampModalOpen}
        onClose={() => setIsStampModalOpen(false)}
        onSelectStamp={(dataUrl) => insertGraphicOnCurrentPage('stamp', dataUrl, 0.3, 0.11)}
        lang={lang}
      />

      <InstallAppModal
        isOpen={isInstallModalOpen}
        onClose={() => setIsInstallModalOpen(false)}
        canInstallNatively={Boolean(deferredInstallPrompt)}
        onTriggerNativeInstall={triggerNativeInstall}
        isOffline={isOffline}
        lang={lang}
      />

      <PageTextModal
        isOpen={isPageTextModalOpen}
        onClose={() => setIsPageTextModalOpen(false)}
        currentPage={currentPage}
        totalPages={totalPages}
        currentPageText={pagesTextMap.get(currentPage) || ''}
        allPagesTextMap={pagesTextMap}
        lang={lang}
      />

      <AboutVersionModal
        isOpen={isAboutModalOpen}
        onClose={() => setIsAboutModalOpen(false)}
        hasUnsavedChanges={session.unsavedTabIds.size > 0}
        lang={lang}
      />

      <PasswordModal
        isOpen={Boolean(passwordPrompt)}
        fileName={passwordPrompt?.fileName ?? ''}
        incorrect={Boolean(passwordPrompt?.incorrect)}
        joins={Boolean(passwordPrompt?.joins)}
        lang={lang}
        onSubmit={session.submitPasswordPrompt}
        onCancel={session.cancelPasswordPrompt}
      />

      <PrintProgressDialog isOpen={isPreparingPrint} />
    </>
  );
}
