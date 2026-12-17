import { editSignature } from '../services/dirtyState';
import {
  exportFlattenedPdfBytes,
  InvalidPdfOutputError,
  renderPageThumbnail,
  verifyPdfOutput,
} from '../services/pdfEngine';
import { getPlatform } from '../platform';
import { activeTabOf, markActiveTabSaved, setDoc, useDocStore } from '../state/documentStore';
import { say, setUi, showToast } from '../state/uiStore';

const activeDoc = () => activeTabOf(useDocStore.getState());

/** The original bytes with every edit applied (annotations, fields, watermark, page numbers, metadata). */
async function buildFinalPdfBytes(): Promise<Uint8Array | null> {
  const tab = activeDoc();
  if (!tab?.pdfBytes) return null;
  return await exportFlattenedPdfBytes(
    tab.pdfBytes,
    tab.annotations,
    tab.formFields,
    tab.watermark,
    tab.pageNumbers,
    tab.metadata
  );
}

/**
 * Builds the final bytes and re-opens them before anything is written: if the result is not a
 * complete PDF with the same page count, we stop here and the original file is never touched.
 */
async function buildVerifiedPdfBytes(): Promise<Uint8Array | null> {
  const bytes = await buildFinalPdfBytes();
  if (!bytes) return null;
  await verifyPdfOutput(bytes, useDocStore.getState().pdfDoc?.numPages);
  return bytes;
}

export function saveErrorMessage(err: unknown, arFallback: string, enFallback: string): string {
  if (err instanceof InvalidPdfOutputError) {
    return say(
      'تعذّر إنشاء ملف PDF سليم، لم يتم حفظ أي شيء والملف الأصلي كما هو',
      'Could not build a valid PDF. Nothing was saved and your original file is untouched'
    );
  }
  return say(arFallback, enFallback);
}

/**
 * Save over the original file.
 * The in-memory document (`pdfBytes`) and its edit state (annotations, form fields, watermark,
 * page numbers, undo history) stay exactly as they are: every save is rebuilt from the clean
 * original plus the current edits. Replacing `pdfBytes` with the saved (flattened) bytes would
 * stamp the watermark / page numbers / field values a second time on the next save and throw
 * away the user's ability to keep editing or undo.
 */
export async function saveOverwriteOriginal(): Promise<void> {
  const tab = activeDoc();
  if (!tab?.pdfBytes) return;
  const signatureAtSave = editSignature(tab);
  const { fileName, desktopFilePath, fileHandle } = tab;
  setUi.isExporting(true);
  try {
    const finalBytes = await buildVerifiedPdfBytes();
    if (!finalBytes) return;

    const result = await getPlatform().saveOverwrite(finalBytes, { desktopFilePath, fileHandle }, fileName);
    if (result.status === 'cancelled') return;

    if (result.handle) setDoc.fileHandle(result.handle);
    markActiveTabSaved(signatureAtSave);
    const savedName = result.name || fileName;
    showToast(
      result.how === 'overwrite'
        ? say(`تم الحفظ فوق الملف الأصلي مباشرة (${fileName}) ✓`, `Saved directly over original file (${fileName}) ✓`)
        : result.how === 'picker'
        ? say(`تم حفظ التعديلات على الملف (${savedName}) ✓`, `Saved changes to (${savedName}) ✓`)
        : say(`تم حفظ الملف بنفس الاسم الأصلي (${fileName}) ✓`, `Saved file as (${fileName}) ✓`)
    );
  } catch (err) {
    console.error('Save overwrite error:', err);
    showToast(saveErrorMessage(err, 'حدث خطأ أثناء حفظ الملف', 'Error saving PDF file'));
  } finally {
    setUi.isExporting(false);
  }
}

/** Save As: the user picks a new location / file name. */
export async function saveAsNewFile(): Promise<void> {
  const tab = activeDoc();
  if (!tab?.pdfBytes) return;
  const signatureAtSave = editSignature(tab);
  setUi.isExporting(true);
  try {
    const finalBytes = await buildVerifiedPdfBytes();
    if (!finalBytes) return;

    const result = await getPlatform().saveAs(finalBytes, tab.fileName);
    if (result.status === 'cancelled') return;

    if (result.handle) setDoc.fileHandle(result.handle);
    if (result.name) setDoc.fileName(result.name);
    markActiveTabSaved(signatureAtSave);
    showToast(
      result.how === 'picker'
        ? say(`تم حفظ الملف باسم "${result.name}" بنجاح ✓`, `Saved file as "${result.name}" ✓`)
        : say('تم حفظ الملف بنجاح ✓', 'File saved successfully ✓')
    );
  } catch (err) {
    console.error('Save as error:', err);
    showToast(saveErrorMessage(err, 'حدث خطأ أثناء الحفظ باسم', 'Error during Save As'));
  } finally {
    setUi.isExporting(false);
  }
}

/** Save a modified copy next to the original (-معدل.pdf / -modified.pdf). */
export async function saveModifiedCopy(): Promise<void> {
  const tab = activeDoc();
  if (!tab?.pdfBytes) return;
  setUi.isExporting(true);
  try {
    const finalBytes = await buildVerifiedPdfBytes();
    if (!finalBytes) return;
    const cleanName = (tab.fileName || 'Document').replace(/\.pdf$/i, '');
    getPlatform().download(finalBytes, `${cleanName}${say('-معدل.pdf', '-modified.pdf')}`);
    showToast(
      say(
        'تم تنزيل نسخة PDF معدلة بكامل الحقول والتعديلات ✓',
        'Downloaded modified PDF copy with all fields & edits ✓'
      )
    );
  } catch (err) {
    console.error('Export error:', err);
    showToast(saveErrorMessage(err, 'حدث خطأ أثناء تصدير الملف', 'Error exporting PDF'));
  } finally {
    setUi.isExporting(false);
  }
}

export async function exportCurrentPagePng(): Promise<void> {
  const { pdfDoc } = useDocStore.getState();
  const tab = activeDoc();
  if (!pdfDoc || !tab) return;
  const page = tab.currentPage;
  const dataUrl = await renderPageThumbnail(pdfDoc, page, 1600);
  getPlatform().download(dataUrl, `${(tab.fileName || 'Document').replace(/\.pdf$/i, '')}-page-${page}.png`);
  showToast(say(`تم حفظ الصفحة ${page} كصورة عالية الدقة`, `Saved page ${page} as high-res PNG`));
}

export async function printPdf(): Promise<void> {
  if (!activeDoc()?.pdfBytes) return;
  setUi.isExporting(true);
  try {
    const finalBytes = await buildFinalPdfBytes();
    if (!finalBytes) return;
    getPlatform().print(finalBytes);
  } finally {
    setUi.isExporting(false);
  }
}
