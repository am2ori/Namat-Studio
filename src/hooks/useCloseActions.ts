import { unsavedInFiles } from '../services/countedWords';
import { useRef } from 'react';
import type { AppLanguage, OpenPdfDocumentTab } from '../types/pdf';
import { askQuestion } from '../platform/confirmHost';
import { hasUnsavedChanges } from '../services/dirtyState';
import type { DocumentSession } from './useDocumentSession';

interface CloseActionsDeps {
  session: DocumentSession;
  /** False when the document was not saved: then nothing is closed. */
  saveTabBeforeClosing: (tabId: string) => Promise<boolean>;
  lang: AppLanguage;
}

/** Closing one tab, the other tabs, or everything. Unsaved work is never lost without the user saying so. */
export function useCloseActions({ session, saveTabBeforeClosing, lang }: CloseActionsDeps) {
  const { getDocs, getActiveDoc, closeTabs, forgetUnsavedEdits } = session;
  const askingRef = useRef(false);
  const lastJobRef = useRef<Promise<void>>(Promise.resolve());

  /** What to do with the unsaved changes in `docs`; null means that nothing may be closed. */
  const settleUnsaved = async (docs: OpenPdfDocumentTab[]): Promise<'nothing-lost' | 'discard' | null> => {
    const unsaved = docs.filter(hasUnsavedChanges);
    if (unsaved.length === 0) return 'nothing-lost';

    const names = unsaved.map((d) => `«${d.fileName}»`).join(lang === 'ar' ? '، ' : ', ');
    const isOne = unsaved.length === 1;
    askingRef.current = true;
    const answer = await askQuestion({
      title: lang === 'ar' ? 'تعديلات غير محفوظة' : 'Unsaved changes',
      message:
        lang === 'ar'
          ? isOne
            ? `في الملف ${names} تعديلات غير محفوظة. هل تريد حفظها قبل الإغلاق؟`
            : __MOBILE__
              ? unsavedInFiles(unsaved.length, names, 'ar')
              : `في ${unsaved.length} ملفات تعديلات غير محفوظة: ${names}. هل تريد حفظها قبل الإغلاق؟`
          : isOne
            ? `${names} has unsaved changes. Do you want to save them before closing?`
            : `${unsaved.length} files have unsaved changes: ${names}. Do you want to save them before closing?`,
      choices: [
        { id: 'discard', label: lang === 'ar' ? 'إغلاق بدون حفظ' : "Don't save", tone: 'danger' },
        {
          id: 'save',
          label: lang === 'ar' ? 'حفظ وإغلاق' : 'Save and close',
          tone: 'main',
        },
      ],
    }).finally(() => {
      askingRef.current = false;
    });
    if (answer === null) return null;
    if (answer === 'discard') return 'discard';
    for (const tab of unsaved) {
      if (!(await saveTabBeforeClosing(tab.id))) return null;
    }
    return 'nothing-lost';
  };

  /**
   * One closing after the other, so that pressing Ctrl+W twice closes two tabs. While the user is being asked, more of
   * them are dropped: a second click on X must not ask the same question again.
   */
  const inTurn = (job: () => Promise<void>): Promise<void> => {
    if (askingRef.current) return Promise.resolve();
    const run = lastJobRef.current.then(job);
    lastJobRef.current = run.catch(() => {});
    return run;
  };

  /** `which` is asked when it is this closing's turn, not when the key was pressed. */
  const closeSome = (which: () => string[]) =>
    inTurn(async () => {
      const ids = which();
      const answer = await settleUnsaved(getDocs().filter((d) => ids.includes(d.id)));
      if (answer) await closeTabs(ids, { discardChanges: answer === 'discard' });
    });

  return {
    closeTab: (tabId: string) => closeSome(() => [tabId]),
    closeActiveTab: () =>
      closeSome(() => {
        const active = getActiveDoc();
        return active ? [active.id] : [];
      }),
    closeOtherTabs: (keepTabId: string) =>
      closeSome(() =>
        getDocs()
          .map((d) => d.id)
          .filter((id) => id !== keepTabId)
      ),
    /** The whole window is about to close: `close` runs when no work is lost, or the user lets it go. */
    closeEverything: (close: () => Promise<void>) =>
      inTurn(async () => {
        const answer = await settleUnsaved(getDocs());
        if (!answer) return;
        if (answer === 'discard') await forgetUnsavedEdits(getDocs().map((d) => d.id));
        await close();
      }),
  };
}
