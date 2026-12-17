import { create } from 'zustand';
import type { SetStateAction } from 'react';
import type { AppLanguage, AppWorkspaceTab, PageViewMode, ToolType } from '../types/pdf';

/** Chrome's "install this app" event: not part of the standard DOM typings. */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type MenuId = 'file' | 'view' | 'edit' | 'saveDropdown';

/** What the screen is showing and how it is set up: nothing here belongs to one PDF. */
export interface UiValues {
  lang: AppLanguage;
  pageViewMode: PageViewMode;
  openMenuId: MenuId | null;
  activeTab: AppWorkspaceTab;
  activeTool: ToolType;
  isViewOnlyLocked: boolean;
  showThumbnailsSidebar: boolean;
  showSearchBar: boolean;
  highlightFormFields: boolean;
  darkMode: boolean;
  nightPaperMode: boolean;
  isPresentationOpen: boolean;
  isFullscreen: boolean;
  isAboutModalOpen: boolean;
  isSignatureModalOpen: boolean;
  isStampModalOpen: boolean;
  isInstallModalOpen: boolean;
  isPageTextModalOpen: boolean;
  isDraggingFileOver: boolean;
  isExporting: boolean;
  isOffline: boolean;
  deferredInstallPrompt: BeforeInstallPromptEvent | null;
  toastMessage: string | null;
}

export const LANG_STORAGE_KEY = 'uts_pdf_lang';
export const VIEW_MODE_STORAGE_KEY = 'uts_pdf_view_mode';
const TOAST_MS = 3400;

function browserStorage(): Storage | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined;
  } catch {
    return undefined; // storage blocked by the browser's privacy settings
  }
}

/** The values the screen starts with: the saved language and view mode, otherwise the defaults. */
export function initialUiValues(storage: Pick<Storage, 'getItem'> | undefined = browserStorage()): UiValues {
  const savedLang = storage?.getItem(LANG_STORAGE_KEY);
  const savedMode = storage?.getItem(VIEW_MODE_STORAGE_KEY);
  return {
    lang: savedLang === 'en' ? 'en' : 'ar',
    // continuous by default: smooth scrolling through the whole document
    pageViewMode: savedMode === 'single' || savedMode === 'two-page' || savedMode === 'continuous' ? savedMode : 'continuous',
    openMenuId: null,
    activeTab: 'read',
    activeTool: 'select',
    isViewOnlyLocked: false,
    showThumbnailsSidebar: typeof window !== 'undefined' ? window.innerWidth >= 1150 : true,
    showSearchBar: false,
    highlightFormFields: true,
    darkMode: false,
    nightPaperMode: false,
    isPresentationOpen: false,
    isFullscreen: false,
    isAboutModalOpen: false,
    isSignatureModalOpen: false,
    isStampModalOpen: false,
    isInstallModalOpen: false,
    isPageTextModalOpen: false,
    isDraggingFileOver: false,
    isExporting: false,
    isOffline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
    deferredInstallPrompt: null,
    toastMessage: null,
  };
}

export const useUiStore = create<UiValues>()(() => initialUiValues());

type Setters = { [K in keyof UiValues]: (next: SetStateAction<UiValues[K]>) => void };

function makeSetter<K extends keyof UiValues>(key: K) {
  return (next: SetStateAction<UiValues[K]>) => {
    useUiStore.setState((state) => {
      const value = typeof next === 'function' ? (next as (prev: UiValues[K]) => UiValues[K])(state[key]) : next;
      return Object.is(value, state[key]) ? state : ({ [key]: value } as Pick<UiValues, K>);
    });
  };
}

/**
 * One setter per value, with the same shape as the one `useState` gives (a value or `prev => next`).
 * They live outside React, so they never change identity and never need to be listed as dependencies.
 */
export const setUi = Object.fromEntries(
  (Object.keys(initialUiValues({ getItem: () => null })) as (keyof UiValues)[]).map((key) => [key, makeSetter(key)])
) as Setters;

let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** Shows a short message at the bottom of the screen for a few seconds. */
export function showToast(message: string): void {
  setUi.toastMessage(message);
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => setUi.toastMessage(null), TOAST_MS);
}

/** Saves the choices that must survive a restart, and applies the language to the page itself. */
export function startUiPersistence(
  storage: Pick<Storage, 'setItem'> | undefined = browserStorage(),
  root: HTMLElement = document.documentElement
): () => void {
  const apply = (state: UiValues, previous?: UiValues) => {
    if (!previous || state.lang !== previous.lang) {
      storage?.setItem(LANG_STORAGE_KEY, state.lang);
      root.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
      root.lang = state.lang;
      root.setAttribute('translate', 'no'); // keeps the browser's translate pop-up away
    }
    if (!previous || state.pageViewMode !== previous.pageViewMode) {
      storage?.setItem(VIEW_MODE_STORAGE_KEY, state.pageViewMode);
    }
  };
  apply(useUiStore.getState());
  return useUiStore.subscribe(apply);
}

/** Puts every value back to its start (tests). */
export function resetUiStore(storage: Pick<Storage, 'getItem'> | undefined = browserStorage()): void {
  if (toastTimer) clearTimeout(toastTimer);
  useUiStore.setState(initialUiValues(storage), true);
}

/** The Arabic or the English text, whichever language the screen is in right now. */
export function say(arabic: string, english: string): string {
  return useUiStore.getState().lang === 'ar' ? arabic : english;
}
