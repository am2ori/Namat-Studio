import { useState } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import type {
  AppLanguage,
  PageNumberSettings,
  PdfAnnotation,
  PdfDocumentMetadata,
  PdfFormField,
  WatermarkSettings,
} from '../types/pdf';
import {
  exportEditablePdfBytes,
  exportFlattenedPdfBytes,
  extractPagesBytes,
  protectPdfBytes,
  InvalidPdfOutputError,
  remapAnnotationsOnPagesExtract,
  renderPageThumbnail,
  verifyPdfOutput,
} from '../services/pdfEngine';
import { parsePageRange } from '../services/pageRange';
import {
  formatFileSize,
  percentSaved,
  type CompressionLevel,
  type CompressionSummary,
} from '../services/compressPdf';
import { editSignature } from '../services/dirtyState';
import { getPlatform, type WritableFileHandle } from '../platform';
import { showToast } from '../state/uiStore';

export interface SaveActionsDeps {
  pdfBytes: Uint8Array | null;
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  annotations: PdfAnnotation[];
  formFields: PdfFormField[];
  watermark: WatermarkSettings;
  pageNumbers: PageNumberSettings;
  metadata: PdfDocumentMetadata;
  fileName: string;
  desktopFilePath: string | undefined;
  fileHandle: WritableFileHandle | undefined;
  currentPage: number;
  totalPages: number;
  password?: string;
  lang: AppLanguage;
  setFileName: (name: string) => void;
  setFileHandle: (handle: WritableFileHandle) => void;
  setDesktopFilePath?: (path: string | undefined) => void;
  /** Remember that the active tab's current edits are on disk now. */
  markActiveTabSaved: (signature: string) => void;
}

/** Saving, exporting, printing: everything that turns the document and its edits into a file. */
export function useSaveActions({
  pdfBytes,
  pdfDoc,
  annotations,
  formFields,
  watermark,
  pageNumbers,
  metadata,
  fileName,
  desktopFilePath,
  fileHandle,
  currentPage,
  totalPages,
  password,
  lang,
  setFileName,
  setFileHandle,
  setDesktopFilePath,
  markActiveTabSaved,
}: SaveActionsDeps) {
  const platform = getPlatform();
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const buildPdfBytes = async (mode: 'editable' | 'flattened'): Promise<Uint8Array | null> => {
    if (!pdfBytes) return null;
    if (mode === 'editable') {
      return await exportEditablePdfBytes(
        pdfBytes,
        annotations,
        formFields,
        watermark,
        pageNumbers,
        metadata,
        password
      );
    }
    return await exportFlattenedPdfBytes(
      pdfBytes,
      annotations,
      formFields,
      watermark,
      pageNumbers,
      metadata,
      password
    );
  };

  // Builds the final bytes and re-opens them before anything is written: if the result is not a
  // complete PDF with the same page count, we stop here and the original file is never touched.
  const buildVerifiedPdfBytes = async (mode: 'editable' | 'flattened'): Promise<Uint8Array | null> => {
    const bytes = await buildPdfBytes(mode);
    if (!bytes) return null;
    await verifyPdfOutput(bytes, pdfDoc?.numPages);
    return bytes;
  };

  const saveErrorMessage = (err: unknown, arFallback: string, enFallback: string): string => {
    if (err instanceof InvalidPdfOutputError) {
      return lang === 'ar'
        ? 'تعذّر إنشاء ملف PDF سليم، لم يتم حفظ أي شيء والملف الأصلي كما هو'
        : 'Could not build a valid PDF. Nothing was saved and your original file is untouched';
    }
    return lang === 'ar' ? arFallback : enFallback;
  };

  // Option 1: Editable Save Overwrite directly over the original file.
  // Embeds standard PDF /Annots + Namat edits JSON so the file stays editable on any device.
  const handleSaveOverwriteOriginal = async () => {
    if (!pdfBytes) return;
    const signatureAtSave = editSignature({
      pdfBytes,
      annotations,
      formFields,
      watermark,
      pageNumbers,
      metadata,
    });
    setIsExporting(true);
    try {
      const finalBytes = await buildVerifiedPdfBytes('editable');
      if (!finalBytes) return;

      const result = await platform.saveOverwrite(finalBytes, { desktopFilePath, fileHandle }, fileName);
      if (result.status === 'cancelled') return;

      if (result.handle) setFileHandle(result.handle);
      if (result.fullPath) setDesktopFilePath?.(result.fullPath);
      if (result.how === 'picker' && result.name) setFileName(result.name);
      markActiveTabSaved(signatureAtSave);
      const savedName = result.name || fileName;
      showToast(
        result.how === 'overwrite'
          ? lang === 'ar'
            ? `تم الحفظ فوق الملف الأصلي مباشرة (${fileName}) ✓`
            : `Saved directly over original file (${fileName}) ✓`
          : result.how === 'picker'
            ? lang === 'ar'
              ? `تم حفظ التعديلات على الملف (${savedName}) ✓`
              : `Saved changes to (${savedName}) ✓`
            : lang === 'ar'
              ? `تم حفظ الملف بنفس الاسم الأصلي (${fileName}) ✓`
              : `Saved file as (${fileName}) ✓`
      );
    } catch (err) {
      console.error('Save overwrite error:', err);
      showToast(saveErrorMessage(err, 'حدث خطأ أثناء حفظ الملف', 'Error saving PDF file'));
    } finally {
      setIsExporting(false);
    }
  };

  // Option 2: Editable Save As (Choose new location / filename)
  const handleSaveAsNewFile = async () => {
    if (!pdfBytes) return;
    const signatureAtSave = editSignature({
      pdfBytes,
      annotations,
      formFields,
      watermark,
      pageNumbers,
      metadata,
    });
    setIsExporting(true);
    try {
      const finalBytes = await buildVerifiedPdfBytes('editable');
      if (!finalBytes) return;

      const result = await platform.saveAs(finalBytes, fileName);
      if (result.status === 'cancelled') return;

      if (result.handle) setFileHandle(result.handle);
      if (result.fullPath) setDesktopFilePath?.(result.fullPath);
      if (result.name) setFileName(result.name);
      markActiveTabSaved(signatureAtSave);
      showToast(
        result.how === 'picker'
          ? lang === 'ar'
            ? `تم حفظ الملف باسم "${result.name}" بنجاح ✓`
            : `Saved file as "${result.name}" ✓`
          : lang === 'ar'
            ? 'تم حفظ الملف بنجاح ✓'
            : 'File saved successfully ✓'
      );
    } catch (err) {
      console.error('Save as error:', err);
      showToast(saveErrorMessage(err, 'حدث خطأ أثناء الحفظ باسم', 'Error during Save As'));
    } finally {
      setIsExporting(false);
    }
  };

  // Option 3: Save Flattened Modified Copy (-معدل.pdf / -modified.pdf)
  const handleSaveAndDownloadPdf = async () => {
    if (!pdfBytes) return;
    setIsExporting(true);
    try {
      const finalBytes = await buildVerifiedPdfBytes('flattened');
      if (!finalBytes) return;
      const cleanName = (fileName || 'Document').replace(/\.pdf$/i, '');
      const suffix = lang === 'ar' ? '-معدل.pdf' : '-modified.pdf';
      platform.download(finalBytes, `${cleanName}${suffix}`);
      showToast(
        lang === 'ar'
          ? 'تم تنزيل نسخة PDF معدلة بكامل الحقول والتعديلات ✓'
          : 'Downloaded modified PDF copy with all fields & edits ✓'
      );
    } catch (err) {
      console.error('Export error:', err);
      showToast(saveErrorMessage(err, 'حدث خطأ أثناء تصدير الملف', 'Error exporting PDF'));
    } finally {
      setIsExporting(false);
    }
  };

  // Option 4: Flatten & Export Final PDF (official immutable copy for printing/sharing)
  const handleExportFlattenedPdf = async () => {
    if (!pdfBytes) return;
    setIsExporting(true);
    try {
      const finalBytes = await buildVerifiedPdfBytes('flattened');
      if (!finalBytes) return;
      const cleanName = (fileName || 'Document').replace(/\.pdf$/i, '');
      const flattenedName = lang === 'ar' ? `${cleanName}-نهائي.pdf` : `${cleanName}-flattened.pdf`;
      const result = await platform.saveAs(finalBytes, flattenedName);
      if (result.status === 'cancelled') return;
      showToast(
        lang === 'ar'
          ? 'تم تصدير النسخة المسطّحة النهائية (غير قابلة للتعديل) بنجاح ✓'
          : 'Exported final flattened PDF successfully ✓'
      );
    } catch (err) {
      console.error('Flatten export error:', err);
      showToast(saveErrorMessage(err, 'حدث خطأ أثناء تصدير النسخة المسطّحة', 'Error exporting flattened PDF'));
    } finally {
      setIsExporting(false);
    }
  };

  const handleExtractPages = async (pageNums: number[]) => {
    if (!pdfBytes) return;
    setIsExporting(true);
    try {
      const valid = pageNums.filter((n) => n >= 1 && n <= totalPages);
      const pagesOnly = await extractPagesBytes(pdfBytes, pageNums, password);
      const extracted = await exportFlattenedPdfBytes(
        pagesOnly,
        remapAnnotationsOnPagesExtract(annotations, pageNums),
        remapAnnotationsOnPagesExtract(formFields, pageNums),
        watermark,
        pageNumbers,
        metadata
      );
      await verifyPdfOutput(extracted, valid.length);
      platform.download(extracted, `${(fileName || 'Document').replace(/\.pdf$/i, '')}-extracted.pdf`);
      showToast(
        lang === 'ar' ? 'تم استخراج وتحميل الصفحات المحددة بنجاح!' : 'Extracted selected pages successfully!'
      );
    } catch (err) {
      showToast(err instanceof Error && err.message ? err.message : 'Error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExtractRange = async (spec: string) => {
    const pages = parsePageRange(spec, totalPages);
    if (pages.length === 0) {
      showToast(
        lang === 'ar'
          ? `اكتب أرقام صحيحة بين 1 و ${totalPages}، مثل 1-3, 5`
          : `Enter page numbers between 1 and ${totalPages}, like 1-3, 5`
      );
      return;
    }
    await handleExtractPages(pages);
  };

  const handleExportProtectedPdf = async (secret: string) => {
    if (!pdfBytes) return;
    if (secret.length < 4) {
      showToast(
        lang === 'ar' ? 'كلمة السر قصيرة، استخدم 4 أحرف على الأقل' : 'Password is too short (4+ characters)'
      );
      return;
    }
    setIsExporting(true);
    try {
      const finalBytes = await buildVerifiedPdfBytes('flattened');
      if (!finalBytes) return;
      const locked = await protectPdfBytes(finalBytes, secret);
      const cleanName = (fileName || 'Document').replace(/\.pdf$/i, '');
      const result = await platform.saveAs(
        locked,
        lang === 'ar' ? `${cleanName}-محمي.pdf` : `${cleanName}-protected.pdf`
      );
      if (result.status === 'cancelled') return;
      showToast(
        lang === 'ar'
          ? 'تم حفظ نسخة محمية بكلمة سر. احتفظ بها، لا يمكن استرجاعها ✓'
          : 'Saved a password-protected copy. Keep the password, it cannot be recovered ✓'
      );
    } catch (err) {
      console.error('Protect export error:', err);
      showToast(saveErrorMessage(err, 'تعذّر إنشاء النسخة المحمية', 'Could not create the protected copy'));
    } finally {
      setIsExporting(false);
    }
  };

  /**
   * Saves a lighter copy: large pictures are scaled down and re-saved as JPEG (the heavy code loads only now).
   * Resolves with what happened so the Tools card can show it; null when there is nothing to compress.
   */
  const handleExportCompressedPdf = async (
    level: CompressionLevel,
    onProgress?: (done: number, total: number) => void
  ): Promise<CompressionSummary | null> => {
    if (!pdfBytes) return null;
    setIsExporting(true);
    try {
      const finalBytes = await buildVerifiedPdfBytes('flattened');
      if (!finalBytes) return null;
      const [{ compressPdfBytes }, { browserRasterizer }] = await Promise.all([
        import('../services/compressPdf'),
        import('../platform/imageRaster'),
      ]);
      const result = await compressPdfBytes(finalBytes, level, browserRasterizer, onProgress);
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
      await verifyPdfOutput(result.bytes, pdfDoc?.numPages);
      const cleanName = (fileName || 'Document').replace(/\.pdf$/i, '');
      const saved = await platform.saveAs(
        result.bytes,
        lang === 'ar' ? `${cleanName}-مضغوط.pdf` : `${cleanName}-compressed.pdf`
      );
      if (saved.status === 'cancelled') return summary;
      showToast(
        lang === 'ar'
          ? `تم حفظ نسخة أخف: من ${formatFileSize(result.before)} إلى ${formatFileSize(result.after)} ✓`
          : `Saved a lighter copy: ${formatFileSize(result.before)} → ${formatFileSize(result.after)} ✓`
      );
      return { ...summary, saved: true };
    } catch (err) {
      console.error('Compress export error:', err);
      showToast(saveErrorMessage(err, 'تعذّر ضغط الملف', 'Could not compress the file'));
      return null;
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportCurrentPagePng = async () => {
    if (!pdfDoc) return;
    const dataUrl = await renderPageThumbnail(pdfDoc, currentPage, 1600);
    platform.download(dataUrl, `${(fileName || 'Document').replace(/\.pdf$/i, '')}-page-${currentPage}.png`);
    showToast(
      lang === 'ar'
        ? `تم حفظ الصفحة ${currentPage} كصورة عالية الدقة`
        : `Saved page ${currentPage} as high-res PNG`
    );
  };

  // Option 5 (Mobile-first): Share PDF via native iOS / Android Share Sheet ("Save to Files", WhatsApp, Mail...)
  const handleSharePdf = async () => {
    if (!pdfBytes) return;
    const signatureAtShare = editSignature({
      pdfBytes,
      annotations,
      formFields,
      watermark,
      pageNumbers,
      metadata,
    });
    setIsExporting(true);
    try {
      const finalBytes = await buildVerifiedPdfBytes('editable');
      if (!finalBytes) return;
      const safeName = (fileName || 'Document.pdf').toLowerCase().endsWith('.pdf')
        ? fileName || 'Document.pdf'
        : `${fileName}.pdf`;
      const res = await platform.shareFile(finalBytes, safeName, metadata.title || safeName);
      if (res === 'cancelled') return;
      if (res === 'unsupported') {
        platform.download(finalBytes, safeName);
        markActiveTabSaved(signatureAtShare);
        showToast(lang === 'ar' ? 'تم تنزيل الملف بنجاح ✓' : 'Downloaded PDF successfully ✓');
        return;
      }
      markActiveTabSaved(signatureAtShare);
      showToast(lang === 'ar' ? 'تمت مشاركة الملف بنجاح ✓' : 'Shared PDF successfully ✓');
    } catch (err) {
      console.error('Share PDF error:', err);
      showToast(saveErrorMessage(err, 'حدث خطأ أثناء مشاركة الملف', 'Error sharing PDF'));
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrintPdf = async () => {
    if (!pdfBytes) return;
    setIsExporting(true);
    try {
      const finalBytes = await buildPdfBytes('flattened');
      if (!finalBytes) return;
      platform.print(finalBytes);
    } finally {
      setIsExporting(false);
    }
  };

  return {
    isExporting,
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
