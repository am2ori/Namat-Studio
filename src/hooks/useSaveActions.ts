import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppLanguage, DocEdits, OpenPdfDocumentTab } from '../types/pdf';
import { loadWriterHost, remapAnnotationsOnPagesExtract } from '../services/pdfEngine';
import { InvalidPdfOutputError } from '../services/pdfOutputError';
import { parsePageRange } from '../services/pageRange';
import type { CompressionLevel, CompressionSummary } from '../services/compressPdf';
import { formatFileSize, percentSaved } from '../services/fileSize';
import { askQuestion } from '../platform/confirmHost';
import { editSignature, editsOf, hasUnsavedChanges } from '../services/dirtyState';
import { useLatest } from './useLatest';
import { fingerprintBytes } from '../services/fileFingerprint';
import { readContent, versionOf, type PdfContent } from '../services/pdfContent';
import { getPlatform, type SaveResult } from '../platform';
import { showToast, uiActions } from '../state/uiStore';
import { cutSavedWarning, cutText } from '../services/markLayout';
import type { DocumentSession } from './useDocumentSession';

type Saved = Extract<SaveResult, { status: 'saved' }>;

/** The array of a content for a job of the writer, and whether the job may keep it (it was read for this alone). */
async function forWriter(content: PdfContent): Promise<[Uint8Array, Uint8Array[]]> {
  const bytes = await readContent(content);
  return [bytes, bytes === content ? [] : [bytes]];
}

/**
 * What is made of a document: `editable` is the document itself, `copy` has the marks as part of its pages and a form
 * that can still be filled in, `flattened` has nothing left to change.
 */
type Output = 'editable' | 'copy' | 'flattened';

/** Said for a file made from one that asks for a password: it does not ask, and none is set by itself. */
const noPasswordOnCopy = (lang: AppLanguage): string => {
  // By the words of the button that does it.
  if (lang === 'ar') {
    const button = __MOBILE__ ? 'نسخة محمية بكلمة سر' : 'حفظ نسخة محمية بكلمة سر';
    return `الملف الجديد بلا كلمة مرور. لوضعها افتحه واختر «${button}»`;
  }
  const button = __MOBILE__ ? 'Password-protected copy' : 'Save a password-protected copy';
  return `The new file has no password. To set one, open it and use “${button}”`;
};

const buildPdfBytes = async (
  { pdfBytes, annotations, formFields, watermark, pageNumbers, metadata }: DocEdits,
  output: Output,
  password?: string
): Promise<Uint8Array> => {
  const { runWriter } = await loadWriterHost();
  const [given, give] = await forWriter(pdfBytes);
  return runWriter(
    'exportPdfBytes',
    [
      given,
      annotations,
      formFields,
      watermark,
      pageNumbers,
      metadata,
      { mode: output === 'editable' ? output : 'flattened', keepForm: output === 'copy', password },
    ],
    give
  );
};

/** Re-opens what was built, and gives it back: it moved to the worker and returns. */
const verified = async (bytes: Uint8Array, pages: number, password?: string): Promise<Uint8Array> =>
  (await loadWriterHost()).runWriter('verifyPdfOutput', [bytes, pages, password]);

/** A locked copy of bytes that nothing else needs. */
const locked = async (bytes: Uint8Array, password: string, allowed?: number[] | null): Promise<Uint8Array> =>
  (await loadWriterHost()).runWriter('protectPdfBytes', [bytes, password, allowed], [bytes]);

// Builds the final bytes and re-opens them before anything is written: if the result is not a
// complete PDF with the same page count, we stop here and the original file is never touched.
async function buildVerifiedPdfBytes(tab: OpenPdfDocumentTab, output: Output): Promise<Uint8Array> {
  return verified(await buildPdfBytes(tab, output, tab.password), tab.totalPages);
}

/** The document itself, for its own file. One that asks for its password keeps asking for it. */
async function buildDocumentFile(tab: OpenPdfDocumentTab): Promise<Uint8Array> {
  const bytes = await buildVerifiedPdfBytes(tab, 'editable');
  if (!tab.password) return bytes;
  return verified(await locked(bytes, tab.password, tab.permissions), tab.totalPages, tab.password);
}

const baseName = (tab: OpenPdfDocumentTab): string => (tab.fileName || 'Document').replace(/\.pdf$/i, '');

const sourceOf = ({ desktopFilePath, fileHandle }: OpenPdfDocumentTab) => ({ desktopFilePath, fileHandle });

/** Saving, exporting, printing: everything that turns a document and its edits into a file. */
export function useSaveActions({ session, lang }: { session: DocumentSession; lang: AppLanguage }) {
  const platform = getPlatform();
  const { getActiveDoc, getDocs, markTabSaved, noteUnconfirmedSave } = session;
  const [isExporting, setIsExporting] = useState<boolean>(false);
  /** A save of the document itself is going on, not a print, a share or a copy. */
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const busyRef = useRef(false);
  const lastRunRef = useRef<Promise<unknown>>(Promise.resolve());

  /**
   * Runs one of the actions below for the active document. While it runs (a dialog may be open) another one does
   * nothing, so pressing Ctrl+S twice never writes the same file twice at the same time.
   */
  const run = <T>(
    onError: { log: string; ar: string; en: string },
    action: (tab: OpenPdfDocumentTab) => Promise<T>,
    tab = getActiveDoc()
  ): Promise<T | null> => {
    if (!tab || busyRef.current) return Promise.resolve(null);
    const work = perform(onError, () => action(tab));
    lastRunRef.current = work;
    return work;
  };

  const perform = async <T>(
    onError: { log: string; ar: string; en: string },
    action: () => Promise<T>
  ): Promise<T | null> => {
    busyRef.current = true;
    setIsExporting(true);
    cutText.take();
    try {
      const result = await action();
      // Said last, so that it stands where the word of success stood: not all of the text is in what was made.
      const cut = cutText.take();
      if (cut.length > 0) showToast(cutSavedWarning(cut, lang), 'problem');
      return result;
    } catch (err) {
      console.error(`${onError.log} error:`, err);
      const code = (err as { code?: unknown } | null)?.code;
      // The app that keeps the document has taken it and not confirmed it yet: it may still arrive, so this is no
      // failure, and nothing is marked as saved.
      if (__MOBILE__ && code === 'UNCONFIRMED') {
        showToast(
          lang === 'ar'
            ? 'لم يتأكد الحفظ بعد. تعديلاتك محفوظة هنا.'
            : 'Not confirmed yet. Your changes are kept here.'
        );
        return null;
      }
      const message =
        code === 'NO_SPACE'
          ? lang === 'ar'
            ? 'مساحة التخزين ممتلئة، لم يُحفظ شيء والملف الأصلي كما هو'
            : 'The storage is full. Nothing was saved and your original file is untouched'
          : err instanceof InvalidPdfOutputError
            ? lang === 'ar'
              ? 'تعذّر إنشاء ملف PDF سليم، لم يتم حفظ أي شيء والملف الأصلي كما هو'
              : 'Could not build a valid PDF. Nothing was saved and your original file is untouched'
            : lang === 'ar'
              ? onError.ar
              : onError.en;
      showToast(message, 'problem');
      return null;
    } finally {
      busyRef.current = false;
      setIsExporting(false);
      setIsSaving(false);
    }
  };

  /** What the file of a tab holds now; null when that cannot be told. */
  const fingerprintOnDisk = async ({ desktopFilePath }: OpenPdfDocumentTab) => {
    if (!platform.files || !desktopFilePath) return null;
    // A phone's native side knows it without the file being read.
    if (platform.files.fingerprintOf) {
      return platform.files.fingerprintOf(desktopFilePath).catch(() => null);
    }
    const onDisk = await platform.files.readAgain(desktopFilePath).catch(() => null);
    return onDisk === null ? null : fingerprintBytes(onDisk);
  };

  /** Another program wrote the file since it was opened or saved here. A late save of our own is not that. */
  const isChangedOutside = (tab: OpenPdfDocumentTab, onDisk: string | null) =>
    Boolean(tab.diskFingerprint) &&
    onDisk !== null &&
    onDisk !== tab.diskFingerprint &&
    onDisk !== tab.unconfirmedSave?.fingerprint;

  /** The unconfirmed save has arrived and nothing was changed since: the document is saved. */
  const hasArrived = (tab: OpenPdfDocumentTab, onDisk: string | null) =>
    tab.unconfirmedSave !== undefined &&
    onDisk === tab.unconfirmedSave.fingerprint &&
    editSignature(tab) === tab.unconfirmedSave.signature;

  const confirmArrived = (tab: OpenPdfDocumentTab) =>
    markTabSaved(tab.id, editsOf(tab), {
      savedHere: true,
      diskFingerprint: tab.unconfirmedSave!.fingerprint,
      contentInFile: tab.contentInFile === undefined ? undefined : versionOf(tab.pdfBytes),
    });

  // Coming back to the app is when a slow cloud is likely to have finished.
  const lookForArrived = useLatest(async () => {
    const tab = getActiveDoc();
    if (document.visibilityState !== 'visible' || busyRef.current || !tab?.unconfirmedSave) return;
    if (!hasArrived(tab, await fingerprintOnDisk(tab))) return;
    await confirmArrived(tab);
    showToast(lang === 'ar' ? 'تأكد الحفظ' : 'The save is confirmed');
  });
  useEffect(() => {
    if (!__MOBILE__) return;
    const look = () => void lookForArrived.current();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [lookForArrived]);

  const askWhereToSave = (tab: OpenPdfDocumentTab) =>
    askQuestion({
      title: lang === 'ar' ? 'الملف تغيّر من برنامج آخر' : 'Another program changed this file',
      message:
        lang === 'ar'
          ? `الملف «${tab.fileName}» تغيّر على جهازك بعد أن فتحته هنا. لو حفظت فوقه يضيع ما أُضيف إليه هناك.`
          : `“${tab.fileName}” changed on your device after you opened it here. If you save over it, what was added there is lost.`,
      choices: [
        { id: 'original', label: lang === 'ar' ? 'الحفظ فوقه' : 'Save over it', tone: 'danger' },
        { id: 'new', label: lang === 'ar' ? 'حفظ باسم آخر' : 'Save as another file', tone: 'main' },
      ],
    });

  /** Tabs of signed files for which the person has said what is to happen. */
  const askedAboutSignatureRef = useRef(new Set<string>());

  const askBeforeBreakingSignature = () =>
    askQuestion({
      title: lang === 'ar' ? 'ملف موقّع' : 'Signed file',
      message:
        lang === 'ar'
          ? 'هذا الملف موقّع بشهادة رقمية، والحفظ فوقه يبطل التوقيع. احفظ نسخة ليبقى الأصل موقّعاً.'
          : 'This file is signed with a certificate, and saving over it breaks the signature. Save a copy to keep the signed original.',
      choices: [
        { id: 'new', label: lang === 'ar' ? 'حفظ كنسخة' : 'Save as a copy', tone: 'main' },
        { id: 'original', label: lang === 'ar' ? 'الحفظ فوقه' : 'Save over it', tone: 'danger' },
      ],
    });

  /**
   * Writes a document that stays editable (standard PDF /Annots + Namat edits JSON) over its file, or to a new one.
   * Null when the user cancelled.
   */
  const writeEditable = async (tab: OpenPdfDocumentTab, where: 'original' | 'new'): Promise<Saved | null> => {
    const written = editsOf(tab); // what is saved, even when the user keeps editing while the dialog is open
    setIsSaving(true);
    if (where === 'original' && tab.signed && !askedAboutSignatureRef.current.has(tab.id)) {
      const answer = await askBeforeBreakingSignature();
      if (answer === null) return null;
      if (answer === 'new') where = 'new';
    }
    if (
      __MOBILE__ &&
      where === 'original' &&
      tab.unconfirmedSave &&
      hasArrived(tab, await fingerprintOnDisk(tab))
    ) {
      await confirmArrived(tab);
      return { status: 'saved', how: 'overwrite' };
    }
    const bytes = await buildDocumentFile(tab);
    // Looked at last, right before writing.
    const onDisk = where === 'original' && tab.diskFingerprint ? await fingerprintOnDisk(tab) : null;
    if (isChangedOutside(tab, onDisk)) {
      const answer = await askWhereToSave(tab);
      if (answer === null) return null;
      if (answer === 'new') where = 'new';
    }
    // Phones: the page may be ended while the app writes, and the app then finishes alone. What is handed over is noted
    // with the entry first, so that the file is known as our own when it is opened again.
    const noted = __MOBILE__ && where === 'original' && Boolean(tab.desktopFilePath);
    let fingerprint: string | undefined;
    const before = tab.unconfirmedSave;
    const takeBack = () => (noted ? noteUnconfirmedSave(tab.id, before) : Promise.resolve());
    if (noted) {
      fingerprint = await fingerprintBytes(bytes);
      await noteUnconfirmedSave(tab.id, { fingerprint, signature: editSignature(written) });
    }
    let result: SaveResult;
    try {
      result =
        where === 'original'
          ? await platform.saveOverwrite(bytes, sourceOf(tab), tab.fileName)
          : await platform.saveAs(bytes, tab.fileName, sourceOf(tab));
    } catch (err) {
      // Not confirmed yet: it may still arrive. Any other refusal: nothing is on its way.
      if ((err as { code?: unknown } | null)?.code !== 'UNCONFIRMED') await takeBack();
      throw err;
    }
    if (result.status !== 'saved') await takeBack();
    if (result.status === 'not-writable') {
      showToast(
        __MOBILE__
          ? lang === 'ar'
            ? 'التطبيق الذي جاء منه الملف لا يسمح بتغييره. اختر مكاناً لحفظ نسختك'
            : 'The app this file came from does not allow changing it. Choose where to save your copy'
          : lang === 'ar'
            ? 'تعذر الحفظ فوق الملف الأصلي (ربما مفتوح في برنامج آخر أو للقراءة فقط). اختر مكاناً آخر'
            : 'The original file cannot be written (open in another program, or read-only). Choose another place',
        'problem'
      );
      result = await platform.saveAs(bytes, tab.fileName, sourceOf(tab));
    }
    if (result.status !== 'saved') return null;
    askedAboutSignatureRef.current.add(tab.id); // later saves of this file do not ask again
    await markTabSaved(
      tab.id,
      written,
      {
        savedHere: true,
        fileName: result.how === 'picker' ? result.name : undefined,
        desktopFilePath: result.fullPath,
        fileHandle: result.handle,
        diskFingerprint:
          (result.fullPath ?? tab.desktopFilePath)
            ? (fingerprint ?? (await fingerprintBytes(bytes)))
            : undefined,
        contentInFile: result.lasting ? versionOf(written.pdfBytes) : undefined,
      },
      tab.password ? bytes : undefined
    );
    return result;
  };

  // Option 1: Editable Save Overwrite directly over the original file.
  const handleSaveOverwriteOriginal = () =>
    run(
      { log: 'Save overwrite', ar: 'حدث خطأ أثناء حفظ الملف', en: 'Error saving PDF file' },
      async (tab) => {
        const result = await writeEditable(tab, 'original');
        if (!result) return null;
        const savedName = result.name || tab.fileName;
        showToast(
          result.how === 'overwrite'
            ? lang === 'ar'
              ? `تم الحفظ فوق الملف الأصلي مباشرة (${tab.fileName})`
              : `Saved directly over original file (${tab.fileName})`
            : result.how === 'picker'
              ? lang === 'ar'
                ? `تم حفظ التعديلات على الملف (${savedName})`
                : `Saved changes to (${savedName})`
              : lang === 'ar'
                ? `تم حفظ الملف بنفس الاسم الأصلي (${tab.fileName})`
                : `Saved file as (${tab.fileName})`
        );
        return __MOBILE__ ? { ...result, name: savedName } : undefined;
      }
    );

  // Option 2: Editable Save As (Choose new location / filename)
  const handleSaveAsNewFile = () =>
    run({ log: 'Save as', ar: 'حدث خطأ أثناء الحفظ باسم', en: 'Error during Save As' }, async (tab) => {
      const result = await writeEditable(tab, 'new');
      if (!result) return;
      showToast(
        result.how === 'picker'
          ? lang === 'ar'
            ? `تم حفظ الملف باسم "${result.name}" بنجاح`
            : `Saved file as "${result.name}"`
          : lang === 'ar'
            ? 'تم حفظ الملف بنجاح'
            : 'File saved successfully'
      );
    });

  /** Saves a tab before it is closed. False when it was not saved (cancelled or failed): then it must stay open. */
  const saveTabBeforeClosing = async (tabId: string): Promise<boolean> => {
    await lastRunRef.current; // it may be saving this very document
    const tab = getDocs().find((d) => d.id === tabId);
    if (!tab || !hasUnsavedChanges(tab)) return true;
    const saved = await run(
      { log: 'Save before closing', ar: 'حدث خطأ أثناء حفظ الملف', en: 'Error saving PDF file' },
      () => writeEditable(tab, 'original'),
      tab
    );
    return saved !== null;
  };

  /** Says that a copy was saved; from a document with a password also that the copy has none, and for longer. */
  const sayCopied = (said: string, from: OpenPdfDocumentTab) =>
    from.password
      ? showToast(`${said.replace(/[.!]$/, '')}. ${noPasswordOnCopy(lang)}`, 'problem')
      : showToast(said);

  /** Hands over a copy of the document that is not the document itself (a picture, some of its pages...). */
  const handOver = async (
    tab: OpenPdfDocumentTab,
    bytes: Uint8Array,
    name: string,
    message: string,
    say: (said: string, from: OpenPdfDocumentTab) => void = sayCopied
  ): Promise<void> => {
    const result = await platform.download(bytes, name, sourceOf(tab));
    if (result.status !== 'saved') return;
    say(
      result.how === 'picker'
        ? lang === 'ar'
          ? `تم حفظ "${result.name}"`
          : `Saved "${result.name}"`
        : message,
      tab
    );
  };

  // Option 3: Save Flattened Modified Copy (-معدل.pdf / -modified.pdf)
  const handleSaveAndDownloadPdf = () =>
    run({ log: 'Export', ar: 'حدث خطأ أثناء تصدير الملف', en: 'Error exporting PDF' }, async (tab) => {
      const finalBytes = await buildVerifiedPdfBytes(tab, 'copy');
      await handOver(
        tab,
        finalBytes,
        `${baseName(tab)}${lang === 'ar' ? '-معدل.pdf' : '-modified.pdf'}`,
        lang === 'ar'
          ? 'تم تنزيل نسخة PDF معدلة بكامل الحقول والتعديلات'
          : 'Downloaded modified PDF copy with all fields & edits'
      );
    });

  // Option 4: Flatten & Export Final PDF (official immutable copy for printing/sharing)
  const handleExportFlattenedPdf = () =>
    run(
      {
        log: 'Flatten export',
        ar: 'حدث خطأ أثناء تصدير النسخة المسطّحة',
        en: 'Error exporting flattened PDF',
      },
      async (tab) => {
        const finalBytes = await buildVerifiedPdfBytes(tab, 'flattened');
        const flattenedName = `${baseName(tab)}${lang === 'ar' ? '-نهائي.pdf' : '-flattened.pdf'}`;
        const result = await platform.saveAs(finalBytes, flattenedName, sourceOf(tab));
        if (result.status !== 'saved') return;
        sayCopied(
          lang === 'ar'
            ? 'تم تصدير النسخة المسطّحة النهائية (غير قابلة للتعديل) بنجاح'
            : 'Exported final flattened PDF successfully',
          tab
        );
      }
    );

  const handleExtractPages = (pageNums: number[]) =>
    run(
      { log: 'Extract pages', ar: 'تعذر استخراج الصفحات', en: 'Could not extract the pages' },
      async (tab) => {
        const valid = pageNums.filter((n) => n >= 1 && n <= tab.totalPages);
        if (valid.length === 0) return;
        const { runWriter } = await loadWriterHost();
        const [given, give] = await forWriter(tab.pdfBytes);
        const pages = await runWriter('extractPagesBytes', [given, valid, tab.password], give);
        const extracted = await buildPdfBytes(
          {
            ...tab,
            pdfBytes: pages,
            annotations: remapAnnotationsOnPagesExtract(tab.annotations, valid),
            formFields: remapAnnotationsOnPagesExtract(tab.formFields, valid),
          },
          'copy'
        );
        const checked = await verified(extracted, valid.length);
        await handOver(
          tab,
          checked,
          `${baseName(tab)}${lang === 'ar' ? '-مستخرج.pdf' : '-extracted.pdf'}`,
          lang === 'ar'
            ? 'تم استخراج وتحميل الصفحات المحددة بنجاح!'
            : 'Extracted selected pages successfully!'
        );
      }
    );

  const handleExtractRange = async (spec: string) => {
    const pages = parsePageRange(spec, session.totalPages);
    if (pages.length === 0) {
      showToast(
        lang === 'ar'
          ? `اكتب أرقام صحيحة بين 1 و ${session.totalPages}، مثل 1-3, 5`
          : `Enter page numbers between 1 and ${session.totalPages}, like 1-3, 5`,
        'problem'
      );
      return;
    }
    await handleExtractPages(pages);
  };

  const handleExportProtectedPdf = async (secret: string) => {
    if (secret.length < 4) {
      showToast(
        lang === 'ar' ? 'كلمة السر قصيرة، استخدم 4 أحرف على الأقل' : 'Password is too short (4+ characters)',
        'problem'
      );
      return;
    }
    await run(
      { log: 'Protect export', ar: 'تعذّر إنشاء النسخة المحمية', en: 'Could not create the protected copy' },
      async (tab) => {
        const finalBytes = await buildVerifiedPdfBytes(tab, 'copy');
        const result = await platform.saveAs(
          await locked(finalBytes, secret),
          `${baseName(tab)}${lang === 'ar' ? '-محمي.pdf' : '-protected.pdf'}`,
          sourceOf(tab)
        );
        if (result.status !== 'saved') return;
        showToast(
          lang === 'ar'
            ? 'تم حفظ نسخة محمية بكلمة سر. احتفظ بها، لا يمكن استرجاعها'
            : 'Saved a password-protected copy. Keep the password, it cannot be recovered'
        );
      }
    );
  };

  /**
   * Saves a lighter copy: large pictures are scaled down and re-saved as JPEG (the heavy code loads only now).
   * Resolves with what happened so the Tools card can show it; null when there is nothing to compress.
   */
  const handleExportCompressedPdf = (
    level: CompressionLevel,
    onProgress?: (done: number, total: number) => void
  ): Promise<CompressionSummary | null> =>
    run({ log: 'Compress export', ar: 'تعذّر ضغط الملف', en: 'Could not compress the file' }, async (tab) => {
      const finalBytes = await buildVerifiedPdfBytes(tab, 'copy');
      const [{ compressInWriter }, { browserRasterizer }] = await Promise.all([
        loadWriterHost(),
        import('../platform/imageRaster'),
      ]);
      const result = await compressInWriter(finalBytes, level, { rasterize: browserRasterizer, onProgress });
      const summary: CompressionSummary = {
        before: result.before,
        after: result.after,
        imagesFound: result.imagesFound,
        imagesShrunk: result.imagesShrunk,
        saved: false,
      };
      // nothing worth keeping: say so instead of saving a file that is no lighter
      if (result.imagesShrunk === 0 || percentSaved(result.before, result.after) < 3) {
        showToast(
          lang === 'ar'
            ? 'لا توجد صور كبيرة يمكن تصغيرها، الملف خفيف أصلاً'
            : 'No large pictures to shrink: the file is already light'
        );
        return summary;
      }
      const checked = await verified(result.bytes, tab.totalPages);
      const saved = await platform.saveAs(
        checked,
        `${baseName(tab)}${lang === 'ar' ? '-مضغوط.pdf' : '-compressed.pdf'}`,
        sourceOf(tab)
      );
      if (saved.status !== 'saved') return summary;
      sayCopied(
        lang === 'ar'
          ? `تم حفظ نسخة أخف: من ${formatFileSize(result.before)} إلى ${formatFileSize(result.after)}`
          : `Saved a lighter copy: ${formatFileSize(result.before)} → ${formatFileSize(result.after)}`,
        tab
      );
      return { ...summary, saved: true };
    });

  const handleExportCurrentPagePng = () =>
    run({ log: 'Page picture', ar: 'تعذر حفظ الصفحة كصورة', en: 'Could not save the page' }, async (tab) => {
      const page = tab.currentPage;
      const finalBytes = await buildPdfBytes(tab, 'flattened', tab.password); // the page as it looks, with its edits
      const { renderPagePng } = await import('../services/pagePictures');
      const picture = await renderPagePng(finalBytes, page, 1600);
      await handOver(
        tab,
        picture,
        `${baseName(tab)}${lang === 'ar' ? '-صفحة-' : '-page-'}${page}.png`,
        lang === 'ar' ? `تم حفظ الصفحة ${page} كصورة عالية الدقة` : `Saved page ${page} as high-res PNG`,
        (said) => showToast(said) // a picture never has a password
      );
    });

  // Option 5 (Mobile-first): Share PDF via native iOS / Android Share Sheet ("Save to Files", WhatsApp, Mail...)
  const handleSharePdf = () =>
    run({ log: 'Share PDF', ar: 'حدث خطأ أثناء مشاركة الملف', en: 'Error sharing PDF' }, async (tab) => {
      const written = editsOf(tab);
      const finalBytes = await buildDocumentFile(tab);
      const safeName = `${baseName(tab)}.pdf`;
      const res = await platform.shareFile(finalBytes, safeName, safeName);
      if (res === 'cancelled') return;
      // On a phone, choosing an app in the share sheet says nothing about the file being kept: the edits stay unsaved.
      if (__MOBILE__ && res === 'shared') return;
      if (res === 'unsupported') {
        const result = await platform.download(finalBytes, safeName, sourceOf(tab));
        if (result.status !== 'saved') return;
        await markTabSaved(tab.id, written, {});
        showToast(lang === 'ar' ? 'تم تنزيل الملف بنجاح' : 'Downloaded PDF successfully');
        return;
      }
      await markTabSaved(tab.id, written, {});
      showToast(lang === 'ar' ? 'تمت مشاركة الملف بنجاح' : 'Shared PDF successfully');
    });

  const handlePrintPdf = () =>
    run({ log: 'Print', ar: 'تعذرت طباعة المستند', en: 'Could not print the document' }, async (tab) => {
      const finalBytes = await buildPdfBytes(tab, 'flattened', tab.password);
      const how = await platform.print(finalBytes);
      if (how === 'done') return;
      const { drawPagesForPaper, printInThisWindow } = await import('../services/pagePictures');
      const stop = new AbortController();
      const pages = await drawPagesForPaper(finalBytes, {
        signal: stop.signal,
        onProgress: (done, total) => uiActions.setPrintProgress({ done, total, cancel: () => stop.abort() }),
      }).finally(() => uiActions.setPrintProgress(null));
      if (!pages) return;
      if (how === 'pictures' && platform.printPictures) await platform.printPictures(pages, tab.fileName);
      else await printInThisWindow(pages, () => platform.printWindow());
    });

  const isBusy = useCallback(() => busyRef.current, []);

  return {
    isExporting,
    isSaving,
    isBusy,
    saveTabBeforeClosing,
    handleSaveOverwriteOriginal,
    handleSaveAsNewFile,
    handleSaveAndDownloadPdf,
    handleExportFlattenedPdf,
    handleSharePdf,
    handleExtractPages,
    handleExtractRange,
    handleExportProtectedPdf,
    handleExportCompressedPdf,
    handleExportCurrentPagePng,
    handlePrintPdf,
  };
}
