import { PDFDocument, StandardFonts } from 'pdf-lib';
import type { Page } from '@playwright/test';

/** Globals that tests plant in the page with `addInitScript` (they run in the browser, so only the type is shared). */
export interface TestWindow extends Window {
  __saves: number[][];
  __csp: string[];
  __injected?: boolean;
  __idbPuts: Record<string, number>;
  __persistCalls: number;
  showSaveFilePicker?: () => Promise<unknown>;
}

/** Builds a small multi-page PDF in memory so tests need no binary fixtures. */
export async function makeSamplePdf(pages = 3): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([400, 300]);
    page.drawText(`Sample page ${i}`, { x: 50, y: 150, size: 24, font });
  }
  return Buffer.from(await doc.save());
}

export async function openPdf(page: Page, pdf: Buffer, name = 'sample.pdf', pageCount = 3) {
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name,
    mimeType: 'application/pdf',
    buffer: pdf,
  });
  await page.getByText(`1 / ${pageCount}`).first().waitFor();
}

/**
 * Replaces the File System Access save picker with a fake that records every written file,
 * so "save over the original" can be exercised without a native dialog.
 */
export async function installFakeSavePicker(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as TestWindow;
    w.__saves = [];
    w.showSaveFilePicker = async () => ({
      name: 'sample.pdf',
      createWritable: async () => {
        let data: Uint8Array = new Uint8Array();
        return {
          write: async (chunk: BlobPart) => {
            data = new Uint8Array(await new Blob([chunk]).arrayBuffer());
          },
          close: async () => {
            w.__saves.push(Array.from(data));
          },
        };
      },
    });
  });
}

export async function readSaves(page: Page): Promise<Buffer[]> {
  const saves: number[][] = await page.evaluate(() => (window as unknown as TestWindow).__saves);
  return saves.map((s) => Buffer.from(s));
}
