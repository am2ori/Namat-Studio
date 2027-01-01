/**
 * A page's small picture with what was put on it: the picture as it is, and over it the edits as the saved file will
 * have them, painted by the same painter at the small size.
 */
import type * as pdfjsLib from 'pdfjs-dist';
import type { PageNumberSettings, PdfAnnotation, PdfFormField, WatermarkSettings } from '../types/pdf';

export interface PageEdits {
  annotations: PdfAnnotation[];
  formFields: PdfFormField[];
  watermark: WatermarkSettings;
  pageNumbers: PageNumberSettings;
}

/** `null` when the edits put nothing to be seen on the page. */
export async function editedThumbnail(
  picture: string,
  doc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  totalPages: number,
  edits: PageEdits
): Promise<string | null> {
  const base = new Image();
  base.src = picture;
  await base.decode();
  const { width, height } = (await doc.getPage(pageNumber)).getViewport({ scale: 1 });
  const scale = base.naturalWidth / width;
  const { drawOverlayOnPage } = await import('./pdfWriter');
  const overlay = await drawOverlayOnPage(
    width,
    height,
    edits.annotations,
    edits.formFields,
    edits.watermark,
    edits.pageNumbers,
    pageNumber,
    totalPages,
    [],
    scale
  );
  if (!overlay || overlay.tiles.length === 0) return null;

  const canvas = document.createElement('canvas');
  canvas.width = base.naturalWidth;
  canvas.height = base.naturalHeight;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;
  ctx.drawImage(base, 0, 0);
  for (const tile of overlay.tiles) {
    const drawn = await createImageBitmap(new Blob([tile.png as BlobPart], { type: 'image/png' }));
    ctx.drawImage(drawn, tile.x * scale, tile.y * scale, tile.width * scale, tile.height * scale);
    drawn.close();
  }
  const url = canvas.toDataURL('image/jpeg', 0.85);
  canvas.width = 0; // its memory goes at once
  canvas.height = 0;
  return url;
}
