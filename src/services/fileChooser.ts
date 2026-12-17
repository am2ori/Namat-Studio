/**
 * The page's hidden file inputs. Where the platform has no native file dialog, "Open" and "Insert
 * picture" click these; whoever renders them registers them here so the rest of the app can ask
 * without holding on to a DOM element.
 */
let pdfInput: HTMLInputElement | null = null;
let imageInput: HTMLInputElement | null = null;

export function registerFileInputs(inputs: { pdf: HTMLInputElement | null; image: HTMLInputElement | null }): void {
  pdfInput = inputs.pdf;
  imageInput = inputs.image;
}

/** Shows the browser's own "choose PDF files" window. */
export function clickPdfInput(): void {
  pdfInput?.click();
}

/** Shows the browser's own "choose a picture" window. */
export function pickImage(): void {
  imageInput?.click();
}
