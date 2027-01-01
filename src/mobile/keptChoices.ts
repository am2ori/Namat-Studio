import type { MobileShell } from '../platform/types';
import { defaultLang, uiActions, useUiStore, type UiValues } from '../state/uiStore';

/**
 * The look, the language and the way the pages are shown, as chosen. The web view writes its own storage to the disk some
 * seconds late, so a choice made just before the app is swiped away would be lost: the app keeps it too, at once. The
 * page's storage still serves the first picture; where the two differ, what the app kept is what was chosen last.
 */
const CHOICES: {
  key: string;
  /** What is kept for the state: empty for the phone's own language, which is not named in the page's storage. */
  of: (state: UiValues) => string;
  apply: (kept: string) => void;
  /** The page's storage holds it only once it was chosen. The view mode is written there at every start. */
  storedOnlyWhenChosen: boolean;
}[] = [
  {
    key: 'namat_lang',
    storedOnlyWhenChosen: true,
    of: (s) => (s.lang === defaultLang() ? '' : s.lang),
    apply: (kept) => uiActions.setLang(kept === 'ar' || kept === 'en' ? kept : defaultLang()),
  },
  {
    key: 'namat_mobile_theme',
    storedOnlyWhenChosen: true,
    of: (s) => (s.darkMode ? 'dark' : 'light'),
    apply: (kept) => uiActions.setDarkMode(kept === 'dark'),
  },
  {
    key: 'namat_view_mode',
    storedOnlyWhenChosen: false,
    of: (s) => s.pageViewMode,
    apply: (kept) => {
      if (kept === 'single' || kept === 'two-page' || kept === 'continuous') uiActions.setPageViewMode(kept);
    },
  },
];

/** Keeps each change from now on, and brings back what was kept. Returns what ends the keeping. */
export function keepChoices(shell: Pick<MobileShell, 'keep' | 'kept'>): () => void {
  /** Chosen since the start: what comes back from the app is older. */
  const chosen = new Set<string>();
  const failed = (err: unknown) => console.warn('A choice could not be kept:', err);
  const stop = useUiStore.subscribe((state, before) => {
    for (const { key, of } of CHOICES) {
      if (of(state) === of(before)) continue;
      chosen.add(key);
      void shell.keep(key, of(state)).catch(failed);
    }
  });

  for (const { key, of, apply, storedOnlyWhenChosen } of CHOICES) {
    void shell
      .kept(key)
      .then((kept) => {
        if (chosen.has(key)) return;
        if (kept === null) {
          // chosen before the app kept choices: what the page's storage holds only for a choice
          const stored = storedOnlyWhenChosen ? localStorage.getItem(key) : null;
          return stored === null ? undefined : shell.keep(key, stored);
        }
        if (kept !== of(useUiStore.getState())) {
          apply(kept);
          chosen.delete(key); // putting it back is not a new choice
        }
      })
      .catch(failed);
  }
  return stop;
}
