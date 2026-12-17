/**
 * Interface state that does not belong to any one document: language, menus, dialogs, view options,
 * the toast. Components read it with selectors (`useUiStore((s) => s.lang)`), so a change only
 * re-renders what uses it, and any module can change it through `uiActions`.
 */
import { create } from 'zustand';
import type { AppLanguage, AppWorkspaceTab, PageViewMode, ToolType } from '../types/pdf';
import type { MenuId } from '../components/AppMenuBar';

/** Chrome's "install this app" event: not part of the standard DOM typings. */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface UiValues {
  lang: AppLanguage;
  pageViewMode: PageViewMode;
  openMenuId: MenuId | null;
  isPresentationOpen: boolean;
  isFullscreen: boolean;
  isAboutModalOpen: boolean;
  isSignatureModalOpen: boolean;
  isStampModalOpen: boolean;
  isInstallModalOpen: boolean;
  isPageTextModalOpen: boolean;
  deferredInstallPrompt: BeforeInstallPromptEvent | null;
  isOffline: boolean;
  activeTab: AppWorkspaceTab;
  activeTool: ToolType;
  isViewOnlyLocked: boolean;
  showThumbnailsSidebar: boolean;
  showSearchBar: boolean;
  highlightFormFields: boolean;
  darkMode: boolean;
  nightPaperMode: boolean;
  isDraggingFileOver: boolean;
  toastMessage: string | null;
}

function readLang(): AppLanguage {
  const saved = localStorage.getItem('namat_lang') ?? localStorage.getItem('uts_pdf_lang');
  return saved === 'en' ? 'en' : 'ar';
}

function readViewMode(): PageViewMode {
  const saved = localStorage.getItem('namat_view_mode') ?? localStorage.getItem('uts_pdf_view_mode');
  return saved === 'single' || saved === 'two-page' || saved === 'continuous' ? saved : 'continuous';
}

export const useUiStore = create<UiValues>()(() => ({
  lang: readLang(),
  pageViewMode: readViewMode(),
  openMenuId: null,
  isPresentationOpen: false,
  isFullscreen: false,
  isAboutModalOpen: false,
  isSignatureModalOpen: false,
  isStampModalOpen: false,
  isInstallModalOpen: false,
  isPageTextModalOpen: false,
  deferredInstallPrompt: null,
  isOffline: !navigator.onLine,
  activeTab: 'read',
  activeTool: 'select',
  isViewOnlyLocked: false,
  showThumbnailsSidebar: window.innerWidth >= 1150,
  showSearchBar: false,
  highlightFormFields: true,
  darkMode: false,
  nightPaperMode: false,
  isDraggingFileOver: false,
  toastMessage: null,
}));

type Updater<T> = T | ((previous: T) => T);

/** A setter with the same shape as React's: pass a value, or a function of the previous value. */
function setterFor<K extends keyof UiValues>(key: K) {
  return (value: Updater<UiValues[K]>): void => {
    useUiStore.setState((state) => {
      const next =
        typeof value === 'function' ? (value as (previous: UiValues[K]) => UiValues[K])(state[key]) : value;
      return { [key]: next } as Pick<UiValues, K>;
    });
  };
}

export const uiActions = {
  setLang: setterFor('lang'),
  setPageViewMode: setterFor('pageViewMode'),
  setOpenMenuId: setterFor('openMenuId'),
  setIsPresentationOpen: setterFor('isPresentationOpen'),
  setIsFullscreen: setterFor('isFullscreen'),
  setIsAboutModalOpen: setterFor('isAboutModalOpen'),
  setIsSignatureModalOpen: setterFor('isSignatureModalOpen'),
  setIsStampModalOpen: setterFor('isStampModalOpen'),
  setIsInstallModalOpen: setterFor('isInstallModalOpen'),
  setIsPageTextModalOpen: setterFor('isPageTextModalOpen'),
  setDeferredInstallPrompt: setterFor('deferredInstallPrompt'),
  setIsOffline: setterFor('isOffline'),
  setActiveTab: setterFor('activeTab'),
  setActiveTool: setterFor('activeTool'),
  setIsViewOnlyLocked: setterFor('isViewOnlyLocked'),
  setShowThumbnailsSidebar: setterFor('showThumbnailsSidebar'),
  setShowSearchBar: setterFor('showSearchBar'),
  setHighlightFormFields: setterFor('highlightFormFields'),
  setDarkMode: setterFor('darkMode'),
  setNightPaperMode: setterFor('nightPaperMode'),
  setIsDraggingFileOver: setterFor('isDraggingFileOver'),
};

const text = (arabic: string, english: string): string =>
  useUiStore.getState().lang === 'ar' ? arabic : english;

/** Shows a short message at the bottom of the window (for about 3.4 seconds). */
export function showToast(message: string): void {
  useUiStore.setState({ toastMessage: message });
  setTimeout(() => {
    useUiStore.setState((state) => (state.toastMessage === message ? { toastMessage: null } : state));
  }, 3400);
}

export function toggleFullscreen(): void {
  if (document.fullscreenElement) {
    document.exitFullscreen?.().catch(() => {});
  } else {
    document.documentElement.requestFullscreen?.().catch(() => {});
  }
}

/** Shows the browser's own "install" prompt that was kept for later. */
export async function triggerNativeInstall(): Promise<void> {
  const prompt = useUiStore.getState().deferredInstallPrompt;
  if (!prompt) return;
  void prompt.prompt();
  const choice = await prompt.userChoice;
  if (choice?.outcome === 'accepted') {
    uiActions.setDeferredInstallPrompt(null);
    uiActions.setIsInstallModalOpen(false);
    showToast(text('تم تثبيت التطبيق بنجاح!', 'App installed successfully!'));
  }
}

export function notifyWentOffline(): void {
  uiActions.setIsOffline(true);
  showToast(
    text(
      'أنت الآن في وضع عدم الاتصال — البرنامج يعمل بكامل مميزاته بدون إنترنت ✓',
      'Offline mode active — all features work without internet ✓'
    )
  );
}
