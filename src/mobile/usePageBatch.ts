/**
 * Turning, copying and deleting several chosen pages: one change and one undo step, however many pages. The pages are
 * changed by the same means as one page at a time, and the file is written once.
 */
import { readContent } from '../services/pdfContent';
import { flushSync } from 'react-dom';
import type { DocSnapshot } from '../types/pdf';
import type { DocumentSession } from '../hooks/useDocumentSession';
import {
  loadPdfWriter,
  remapAnnotationsOnPageDuplicate,
  rotateAnnotationsForPage,
  rotateFormFieldsForPage,
} from '../services/pdfEngine';
import { showToast, useUiStore } from '../state/uiStore';

type Edits = Pick<DocSnapshot, 'annotations' | 'formFields'>;
type Writer = Awaited<ReturnType<typeof loadPdfWriter>>;
type PdfDocument = Awaited<ReturnType<Writer['openUnlocked']>>;

interface Batch {
  apply: (doc: PdfDocument) => Promise<void> | void;
  remap: (edits: Edits) => Edits;
  message: [arabic: string, english: string];
}

export function usePageBatch(session: DocumentSession, recordHistory: (before: DocSnapshot | null) => void) {
  const run = (make: (pageCount: number) => Batch | null) =>
    session.enqueueForActiveDoc(async (open) => {
      const ar = useUiStore.getState().lang === 'ar';
      try {
        const batch = make(open.totalPages);
        if (!batch) return;
        const { openUnlocked, saveWithoutLeftovers } = await loadPdfWriter();
        const doc = await openUnlocked(await readContent(open.pdfBytes), open.password);
        await batch.apply(doc);
        const bytes = await saveWithoutLeftovers(doc);
        let before: DocSnapshot | null = null;
        const shown = await session.replaceActiveDocument(bytes, (edits) => {
          before = { pdfBytes: open.pdfBytes, ...edits };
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
    rotate: (pages: number[], delta: 90 | -90) =>
      run(() => ({
        apply: async (doc) => {
          const { degrees } = await (await loadPdfWriter()).loadPdfLib();
          for (const n of pages) {
            const page = doc.getPage(n - 1);
            page.setRotation(degrees((page.getRotation().angle + delta + 360) % 360));
          }
        },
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

    duplicate: (pages: number[]) =>
      run(() => ({
        apply: async (doc) => {
          for (const n of fromEnd(pages)) {
            const [copy] = await doc.copyPages(doc, [n - 1]);
            doc.insertPage(n, copy);
          }
        },
        remap: (edits) =>
          fromEnd(pages).reduce(
            (e, n) => ({
              annotations: remapAnnotationsOnPageDuplicate(e.annotations, n),
              formFields: remapAnnotationsOnPageDuplicate(e.formFields, n),
            }),
            edits
          ),
        message: [`تم تكرار الصفحات: ${pages.length}`, `Duplicated pages: ${pages.length}`],
      })),

    remove: (pages: number[]) =>
      run((pageCount) => {
        if (pages.length >= pageCount) return null; // a document keeps at least one page
        const without = <T extends { pageNumber: number }>(items: T[]): T[] =>
          items
            .filter((item) => !pages.includes(item.pageNumber))
            .map((item) => ({
              ...item,
              pageNumber: item.pageNumber - pages.filter((n) => n < item.pageNumber).length,
            }));
        return {
          apply: (doc) => fromEnd(pages).forEach((n) => doc.removePage(n - 1)),
          remap: ({ annotations, formFields }) => ({
            annotations: without(annotations),
            formFields: without(formFields),
          }),
          message: [`تم حذف الصفحات: ${pages.length}`, `Deleted pages: ${pages.length}`],
        };
      }),
  };
}
