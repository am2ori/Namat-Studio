import { addedFileOf } from '../services/addedFile';
import { mergedFiles, pagesUnprotected, signaturesNotHeld } from '../services/countedWords';
import { isSecondPress } from '../services/pressedTwice';
import { flushSync } from 'react-dom';
import type { AppLanguage, DocSnapshot, PdfFormField } from '../types/pdf';
import {
  destroyPdfDocument,
  extractAllFormFields,
  loadPdfJsDocument,
  passwordAsked,
  loadWriterHost,
  remapAnnotationsOnPageDuplicate,
  remapAnnotationsOnPageInsert,
  remapAnnotationsOnPageMove,
  rotateAnnotationsForPage,
  rotateFormFieldsForPage,
} from '../services/pdfEngine';
import { showToast } from '../state/uiStore';
import { readContent } from '../services/pdfContent';
import { pageNow, pagesMoved, pagesSeen } from '../services/pageNumbers';
import type { DocumentSession } from './useDocumentSession';

type Edits = Pick<DocSnapshot, 'annotations' | 'formFields'>;

interface PageChange {
  bytes: Uint8Array;
  /** Moves the edits along with the pages they sit on. */
  remap: (edits: Edits) => Edits;
  /** The page to show afterwards; the current one stays when it is left out. */
  goToPage?: number;
  message: string;
  /** `problem` where the message says something the person should read: it stays longer. */
  tone?: 'problem';
}

export interface PageOperationsDeps {
  session: DocumentSession;
  lang: AppLanguage;
  /** Remembers the state before a change so it can be undone. */
  recordHistory: (before: DocSnapshot | null, key?: string) => void;
}

/**
 * Rotate, delete, duplicate, move, insert and merge pages. Each one changes the PDF, remaps the edits
 * that sit on the moved pages, and records an undo step. They run one after the other: a second click works on the
 * result of the first one, and on the page it was made for (see `pageNumbers`).
 */
export function usePageOperations({ session, lang, recordHistory }: PageOperationsDeps) {
  const { enqueueForActiveDoc, replaceActiveDocument, jumpToPage, useVectorFontEngine } = session;
  const seen = pagesSeen();

  /**
   * `pressed` is the number the page had on the screen (null: not about one page); the work gets the one it has when
   * its turn comes.
   */
  const change = (
    pressed: number | null,
    work: (
      doc: { pdfBytes: Uint8Array; totalPages: number; password?: string },
      writer: ReturnType<Awaited<ReturnType<typeof loadWriterHost>>['writerFor']>,
      page: number
    ) => Promise<PageChange | null>,
    failure: (error: unknown) => { ar: string; en: string } = () => ({
      ar: 'تعذر تنفيذ العملية على الصفحات',
      en: 'Could not change the pages',
    })
  ): Promise<void> =>
    enqueueForActiveDoc(async (doc) => {
      try {
        const page = pressed === null ? 0 : pageNow(doc.id, pressed, seen);
        if (page === null) return; // deleted by the press before this one
        // An array read for this job alone moves to the worker; the document's own is copied.
        const bytes = await readContent(doc.pdfBytes);
        const { writerFor } = await loadWriterHost();
        const next = await work(
          { ...doc, pdfBytes: bytes },
          writerFor(bytes === doc.pdfBytes ? [] : [bytes]),
          page
        );
        if (!next) return;
        let before: DocSnapshot | null = null;
        const shown = await replaceActiveDocument(next.bytes, (edits) => {
          before = { pdfBytes: doc.pdfBytes, ...edits };
          pagesMoved(doc.id, next.remap);
          return next.remap(edits);
        });
        if (!shown) return;
        flushSync(() => recordHistory(before)); // an undo that waits in the queue has to know about it
        if (next.goToPage) jumpToPage(next.goToPage);
        showToast(next.message, next.tone);
      } catch (err) {
        console.error('Page operation error:', err);
        showToast(failure(err)[lang], 'problem');
      }
    });

  const handleRotatePage = (pressed: number, delta: 90 | -90) =>
    change(pressed, async ({ pdfBytes, password }, writer, pageNum) => ({
      bytes: await writer.rotatePageBytes(pdfBytes, pageNum, delta, password),
      remap: ({ annotations, formFields }) => ({
        annotations: rotateAnnotationsForPage(annotations, pageNum, delta),
        formFields: rotateFormFieldsForPage(formFields, pageNum, delta),
      }),
      message: lang === 'ar' ? `تم تدوير الصفحة ${pageNum}` : `Rotated page ${pageNum}`,
    }));

  const handleRotateAllPages = (delta: 90 | -90) =>
    change(null, async ({ pdfBytes, totalPages, password }, writer) => ({
      bytes: await writer.rotateAllPagesBytes(pdfBytes, delta, password),
      remap: ({ annotations, formFields }) => {
        for (let p = 1; p <= totalPages; p++) {
          annotations = rotateAnnotationsForPage(annotations, p, delta);
          formFields = rotateFormFieldsForPage(formFields, p, delta);
        }
        return { annotations, formFields };
      },
      message: lang === 'ar' ? 'تم تدوير جميع صفحات المستند' : 'Rotated all pages',
    }));

  const handleDeletePage = (pressed: number) =>
    change(pressed, async ({ pdfBytes, totalPages, password }, writer, pageNum) => {
      if (totalPages <= 1) {
        showToast(
          lang === 'ar'
            ? 'لا يمكن حذف الصفحة الوحيدة في المستند'
            : 'The only page of a document cannot be deleted',
          'problem'
        );
        return null;
      }
      const withoutPage = <T extends { pageNumber: number }>(items: T[]): T[] =>
        items
          .filter((item) => item.pageNumber !== pageNum)
          .map((item) => (item.pageNumber > pageNum ? { ...item, pageNumber: item.pageNumber - 1 } : item));
      return {
        bytes: await writer.deletePageBytes(pdfBytes, pageNum, password),
        remap: ({ annotations, formFields }) => ({
          annotations: withoutPage(annotations),
          formFields: withoutPage(formFields),
        }),
        message: lang === 'ar' ? `تم حذف الصفحة ${pageNum}` : `Deleted page ${pageNum}`,
      };
    });

  const handleDuplicatePage = (pressed: number) =>
    isSecondPress(`duplicate-page ${pressed}`)
      ? Promise.resolve()
      : change(pressed, async ({ pdfBytes, password }, writer, pageNum) => ({
          bytes: await writer.duplicatePageBytes(pdfBytes, pageNum, password),
          remap: ({ annotations, formFields }) => ({
            annotations: remapAnnotationsOnPageDuplicate(annotations, pageNum),
            formFields: remapAnnotationsOnPageDuplicate(formFields, pageNum),
          }),
          message: lang === 'ar' ? `تم تكرار الصفحة ${pageNum}` : `Duplicated page ${pageNum}`,
        }));

  const handleMovePage = (pressed: number, place: number) =>
    change(pressed, async ({ pdfBytes, totalPages, password }, writer, fromPage) => {
      const toPage = Math.min(place, totalPages);
      if (fromPage === toPage) return null; // it went there with the press before this one
      return {
        bytes: await writer.movePageBytes(pdfBytes, fromPage, toPage, password),
        remap: ({ annotations, formFields }) => ({
          annotations: remapAnnotationsOnPageMove(annotations, fromPage, toPage),
          formFields: remapAnnotationsOnPageMove(formFields, fromPage, toPage),
        }),
        goToPage: toPage,
        message:
          lang === 'ar'
            ? `تم نقل الصفحة ${fromPage} إلى موضع ${toPage}`
            : `Moved page ${fromPage} to ${toPage}`,
      };
    });

  const handleInsertBlankPage = (pressed: number) =>
    // Not by the place: after the first press the last page is another one.
    isSecondPress('blank-page')
      ? Promise.resolve()
      : change(pressed, async ({ pdfBytes, password }, writer, afterPage) => ({
          bytes: await writer.insertBlankPageBytes(pdfBytes, afterPage, password),
          remap: ({ annotations, formFields }) => ({
            annotations: remapAnnotationsOnPageInsert(annotations, afterPage),
            formFields: remapAnnotationsOnPageInsert(formFields, afterPage),
          }),
          goToPage: afterPage + 1,
          message: lang === 'ar' ? 'تم إضافة صفحة بيضاء جديدة' : 'Inserted blank page',
        }));

  /**
   * For each file what it asks for when opened, with the dialog of opening one; null when the person gives up. A file
   * that only limits what may be done with it asks for nothing. What else is wrong with a file is left to the merge.
   */
  const passwordsOf = async (files: Uint8Array[], chosen: File[]): Promise<(string | undefined)[] | null> => {
    const passwords: (string | undefined)[] = [];
    for (const [nth, bytes] of files.entries()) {
      let password: string | undefined;
      for (;;) {
        try {
          await destroyPdfDocument(await loadPdfJsDocument(bytes, useVectorFontEngine, password));
          break;
        } catch (error) {
          const asked = passwordAsked(error);
          if (!asked) break;
          const entered = await session.promptForPassword(
            chosen[nth].name,
            asked.wrong || Boolean(password),
            true
          );
          if (entered === null) return null;
          password = entered;
        }
      }
      passwords.push(password);
    }
    return passwords;
  };

  const handleMergeFiles = (files: FileList | File[]) => {
    // Taken now: the list empties itself when the file box is cleared for the next choice.
    const chosen = Array.from(files);
    return change(
      null,
      async ({ pdfBytes, totalPages, password }, writer) => {
        const extraBuffers = await Promise.all(
          chosen.map(async (file) => new Uint8Array(await file.arrayBuffer()))
        );
        const passwords = await passwordsOf(extraBuffers, chosen);
        if (!passwords) return null; // given up: nothing is merged, and nothing went wrong
        const {
          bytes: merged,
          added,
          someKeptAsSeen,
          signed,
        } = await writer.mergePdfFilesBytes(pdfBytes, extraBuffers, password, passwords);
        // Ids come from other files and could clash with ours, so they get a prefix of their own.
        const ownId = <T extends { id: string }>(item: T, nth: number): T => ({
          ...item,
          id: `merged_${Date.now().toString(36)}_${nth}_${item.id}`,
        });

        // The merged-in pages may carry form fields: find them so they can be filled like the rest.
        let incoming: PdfFormField[];
        const mergedDoc = await loadPdfJsDocument(merged, useVectorFontEngine, password);
        try {
          incoming = await extractAllFormFields(mergedDoc, totalPages + 1);
        } finally {
          await destroyPdfDocument(mergedDoc);
        }
        // Files that were saved here bring their marks and answers along, to be changed like the rest.
        const marks = added.flatMap((file) => file.annotations).map(ownId);
        if (added.length > 0) {
          const { mergeRestoredFormFields } = await import('../services/editablePdf');
          for (const { formFields, changedSince } of added)
            incoming = mergeRestoredFormFields(incoming, formFields, changedSince);
        }
        // A box that comes in is a field of its own: it shares no answer with one of the same name here.
        incoming = incoming.map((field, nth) => ({
          ...ownId(field, nth),
          group: `merged_${Date.now().toString(36)}_${field.group}`,
        }));
        const unprotected = password ? [] : chosen.filter((_, nth) => passwords[nth]);
        return {
          bytes: merged,
          remap: ({ annotations, formFields }) => ({
            annotations: [...annotations, ...marks],
            formFields: [...formFields, ...incoming],
          }),
          // stays longer: there is something to read
          tone: signed.length > 0 || unprotected.length > 0 ? 'problem' : undefined,
          message: [
            mergedFiles(chosen.length, lang),
            someKeptAsSeen &&
              (lang === 'ar'
                ? 'بعض علاماتها تُرى ولا تُعدّل'
                : 'Some of their marks can be seen but not changed'),
            unprotected.length > 0 &&
              pagesUnprotected(
                unprotected.map((file) => file.name),
                lang
              ),
            signed.length > 0 &&
              signaturesNotHeld(
                signed.map((nth) => chosen[nth].name),
                lang
              ),
          ]
            .filter(Boolean)
            .join('. '),
        };
      },
      (error) => {
        const broken = chosen[addedFileOf(error) ?? -1]?.name;
        const others = chosen.length > 1;
        return {
          ar:
            `تعذر دمج ${broken ? `«${broken}»` : 'الملف'}، تأكد أنه ملف PDF سليم` +
            (others ? '. لم يُضف أي ملف' : ''),
          en:
            `Could not merge ${broken ? `“${broken}”` : 'the file'}. Make sure it is a valid PDF` +
            (others ? '. No file was added' : ''),
        };
      }
    );
  };

  return {
    handleRotatePage,
    handleRotateAllPages,
    handleDeletePage,
    handleDuplicatePage,
    handleMovePage,
    handleInsertBlankPage,
    handleMergeFiles,
  };
}
