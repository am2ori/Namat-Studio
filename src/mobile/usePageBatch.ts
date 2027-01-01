/**
 * Turning, copying and deleting several chosen pages: one change and one undo step, however many pages. The pages are
 * changed by the same means as one page at a time, and the file is written once.
 */
import { isSecondPress } from '../services/pressedTwice';
import { readContent } from '../services/pdfContent';
import { pageNow, pagesMoved, pagesSeen } from '../services/pageNumbers';
import { flushSync } from 'react-dom';
import type { DocSnapshot } from '../types/pdf';
import type { PageEdit } from '../services/pdfWriter';
import type { DocumentSession } from '../hooks/useDocumentSession';
import {
  loadWriterHost,
  remapAnnotationsOnPageDuplicate,
  rotateAnnotationsForPage,
  rotateFormFieldsForPage,
} from '../services/pdfEngine';
import { showToast, useUiStore } from '../state/uiStore';

type Edits = Pick<DocSnapshot, 'annotations' | 'formFields'>;
interface Batch {
  edit: PageEdit;
  remap: (edits: Edits) => Edits;
  message: [arabic: string, english: string];
}

export function usePageBatch(session: DocumentSession, recordHistory: (before: DocSnapshot | null) => void) {
  const seen = pagesSeen();

  /** The pages chosen on the screen, under the numbers they have when the turn of this step comes. */
  const run = (chosen: number[], make: (pages: number[], pageCount: number) => Batch | null) =>
    session.enqueueForActiveDoc(async (open) => {
      const ar = useUiStore.getState().lang === 'ar';
      try {
        const pages = chosen.map((n) => pageNow(open.id, n, seen)).filter((n) => n !== null);
        const batch = pages.length > 0 ? make(pages, open.totalPages) : null;
        if (!batch) return;
        const { runWriter } = await loadWriterHost();
        const given = await readContent(open.pdfBytes);
        const bytes = await runWriter(
          'editPages',
          [given, open.password, batch.edit],
          open.pdfBytes === given ? [] : [given]
        );
        let before: DocSnapshot | null = null;
        const shown = await session.replaceActiveDocument(bytes, (edits) => {
          before = { pdfBytes: open.pdfBytes, ...edits };
          pagesMoved(open.id, batch.remap);
          return batch.remap(edits);
        });
        if (!shown) return;
        flushSync(() => recordHistory(before));
        showToast(batch.message[ar ? 0 : 1]);
      } catch (err) {
        console.error('Page operation error:', err);
        showToast(ar ? 'تعذر تنفيذ العملية على الصفحات' : 'Could not change the pages', 'problem');
      }
    });

  /** From the last page to the first, so that the numbers of the pages still to be done stay right. */
  const fromEnd = (pages: number[]) => [...pages].sort((a, b) => b - a);

  return {
    rotate: (chosen: number[], delta: 90 | -90) =>
      run(chosen, (pages) => ({
        edit: { kind: 'rotate', pages, delta },
        remap: (edits) =>
          pages.reduce(
            (e, n) => ({
              annotations: rotateAnnotationsForPage(e.annotations, n, delta),
              formFields: rotateFormFieldsForPage(e.formFields, n, delta),
            }),
            edits
          ),
        message: [`تم تدوير الصفحات: ${pages.length}`, `Turned pages: ${pages.length}`],
      })),

    duplicate: (chosen: number[]) => {
      if (isSecondPress('duplicate-pages')) return Promise.resolve();
      return run(chosen, (pages) => ({
        edit: { kind: 'duplicate', pages },
        remap: (edits) =>
          fromEnd(pages).reduce(
            (e, n) => ({
              annotations: remapAnnotationsOnPageDuplicate(e.annotations, n),
              formFields: remapAnnotationsOnPageDuplicate(e.formFields, n),
            }),
            edits
          ),
        message: [`تم تكرار الصفحات: ${pages.length}`, `Duplicated pages: ${pages.length}`],
      }));
    },
    remove: (chosen: number[]) =>
      run(chosen, (pages, pageCount) => {
        if (pages.length >= pageCount) return null; // a document keeps at least one page
        const without = <T extends { pageNumber: number }>(items: T[]): T[] =>
          items
            .filter((item) => !pages.includes(item.pageNumber))
            .map((item) => ({
              ...item,
              pageNumber: item.pageNumber - pages.filter((n) => n < item.pageNumber).length,
            }));
        return {
          edit: { kind: 'remove', pages },
          remap: ({ annotations, formFields }) => ({
            annotations: without(annotations),
            formFields: without(formFields),
          }),
          message: [`تم حذف الصفحات: ${pages.length}`, `Deleted pages: ${pages.length}`],
        };
      }),
  };
}
