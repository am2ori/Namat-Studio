import { useEffect, useLayoutEffect } from 'react';
import {
  defaultLang,
  notifyWentOffline,
  uiActions,
  useUiStore,
  type BeforeInstallPromptEvent,
} from './uiStore';
import { desktopUpdateActions } from './desktopUpdateStore';
import { isFullscreen } from '../services/fullscreen';
import { getPlatform } from '../platform';

/**
 * Connects the interface state to the page around it (the `<html>` element, local storage, the
 * browser's fullscreen / install / online events). Mount it once, at the top of the app.
 */
export function useUiEffects(): void {
  const lang = useUiStore((s) => s.lang);
  const pageViewMode = useUiStore((s) => s.pageViewMode);
  const darkMode = useUiStore((s) => s.darkMode);
  const openMenuId = useUiStore((s) => s.openMenuId);

  // Language and direction on <html> before the first picture, without triggering the browser's translate pop-up.
  useLayoutEffect(() => {
    // Only a choice against the phone's language is kept, so that the app follows when that is changed.
    if (__MOBILE__ && lang === defaultLang()) localStorage.removeItem('namat_lang');
    else localStorage.setItem('namat_lang', lang);
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
    document.documentElement.setAttribute('translate', 'no');
    document.title = __MOBILE__
      ? lang === 'ar'
        ? 'نمط PDF'
        : 'Namat PDF'
      : lang === 'ar'
        ? 'ستوديو نمط — Namat Studio'
        : 'Namat Studio — ستوديو نمط';
  }, [lang]);

  useEffect(() => {
    localStorage.setItem('namat_view_mode', pageViewMode);
  }, [pageViewMode]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    if (__MOBILE__) void getPlatform().mobile?.setAppearance(darkMode);
  }, [darkMode]);

  // The native desktop app looks for an update a few seconds after start, once the first screen is up.
  // Web and unsigned builds have no updater, so this does nothing there.
  useEffect(() => {
    if (__MOBILE__) return; // the store updates the phone apps
    const timer = window.setTimeout(() => void desktopUpdateActions.init(), 4000);
    return () => window.clearTimeout(timer);
  }, []);

  // Top menus close when anything else is clicked.
  useEffect(() => {
    if (!openMenuId) return;
    const closeMenu = () => uiActions.setOpenMenuId(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, [openMenuId]);

  useEffect(() => {
    const onFullscreenChange = () => uiActions.setIsFullscreen(isFullscreen());
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  // The PWA install prompt and the online / offline status.
  useEffect(() => {
    if (__MOBILE__) return; // nothing to install, and nothing that needs the network
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      uiActions.setDeferredInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const onOnline = () => uiActions.setIsOffline(false);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', notifyWentOffline);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', notifyWentOffline);
    };
  }, []);
}
