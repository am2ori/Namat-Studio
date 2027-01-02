/**
 * Interface state that does not belong to any one document: language, menus, dialogs, view options,
 * the toast. Components read it with selectors (`useUiStore((s) => s.lang)`), so a change only
 * re-renders what uses it, and any module can change it through `uiActions`.
 */
import { create } from 'zustand';
import type { AppLanguage, AppWorkspaceTab, PageViewMode, ToolType } from '../types/pdf';
import type { MenuId } from '../components/AppMenuBar';
import { isFullscreen, setFullscreen } from '../services/fullscreen';

/** Chrome's "install this app" event: not part of the standard DOM typings. */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface UiValues {
  lang: AppLanguage;
  pageViewMode: PageViewMode;
  openMenuId: MenuId | null;
  /** The start page is shown on demand, over the documents that are open in tabs. */
  isHomeShown: boolean;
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
  toastTone: ToastTone;
  /** Counts the messages, so that the same words said twice are two messages. */
  toastSeq: number;
  /** Pages laid out so far while a document is prepared for the printer. */
  printProgress: PrintProgress | null;
}

/** `problem` is for messages that tell the user something did not work. */
export type ToastTone = 'done' | 'problem';

export interface PrintProgress {
  done: number;
  total: number;
  cancel: () => void;
}

/** What the app speaks until told otherwise: on a phone the language set for it there, elsewhere Arabic. */
export const defaultLang = (): AppLanguage =>
  __MOBILE__ && !navigator.language.toLowerCase().startsWith('ar') ? 'en' : 'ar';

function readLang(): AppLanguage {
  const saved = localStorage.getItem('namat_lang') ?? localStorage.getItem('uts_pdf_lang');
  return saved === 'en' || (__MOBILE__ && saved === 'ar') ? saved : defaultLang();
}

function readViewMode(): PageViewMode {
  const saved = localStorage.getItem('namat_view_mode') ?? localStorage.getItem('uts_pdf_view_mode');
  return saved === 'single' || saved === 'two-page' || saved === 'continuous' ? saved : 'continuous';
}

export const useUiStore = create<UiValues>()(() => ({
  lang: readLang(),
  pageViewMode: readViewMode(),
  openMenuId: null,
  isHomeShown: false,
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
  toastTone: 'done',
  toastSeq: 0,
  printProgress: null,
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
  setIsHomeShown: setterFor('isHomeShown'),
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
  setPrintProgress: setterFor('printProgress'),
};

const text = (arabic: string, english: string): string =>
  useUiStore.getState().lang === 'ar' ? arabic : english;

let toastTimer: ReturnType<typeof setTimeout> | undefined;

let toastSince = 0;

/**
 * Shows a short message at the bottom of the window: about 3.4 seconds, longer when something went wrong, and as long
 * as a long one takes to read. Two problems told at once, as by a merge and by the first change of a file, stand in one
 * message: the second would take the first away before anybody could read it.
 */
export function showToast(message: string, tone: ToastTone = 'done'): void {
  const { toastMessage: before, toastTone } = useUiStore.getState();
  const unread = before && toastTone === 'problem' && Date.now() - toastSince < 1000;
  if (unread && tone === 'problem') message = before.includes(message) ? before : `${before}. ${message}`;
  else toastSince = Date.now();
  clearTimeout(toastTimer);
  useUiStore.setState((s) => ({ toastMessage: message, toastTone: tone, toastSeq: s.toastSeq + 1 }));
  toastTimer = setTimeout(
    () => useUiStore.setState({ toastMessage: null }),
    Math.max(tone === 'problem' ? 6000 : 3400, message.length * 60)
  );
}

export function toggleFullscreen(): void {
  setFullscreen(!isFullscreen()).catch(() => {});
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
      'أنت الآن في وضع عدم الاتصال — البرنامج يعمل بكامل مميزاته بدون إنترنت',
      'Offline mode active — all features work without internet'
    )
  );
}
