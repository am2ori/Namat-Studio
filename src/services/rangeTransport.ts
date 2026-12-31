/** Phones: PDF.js reads a native copy in the parts it needs. */
import * as pdfjsLib from 'pdfjs-dist';
import { readPart, type NativeContent } from './nativeCopy';
import { showToast, useUiStore } from '../state/uiStore';

/** Small: a scanned page is some megabytes, and large parts make PDF.js ask for much more than one page needs. */
export const PART = 64 * 1024;

export function rangeTransport(content: NativeContent): pdfjsLib.PDFDataRangeTransport {
  let stopped = false;
  class Parts extends pdfjsLib.PDFDataRangeTransport {
    override requestDataRange(from: number, to: number): void {
      readPart(content.url, from, to)
        .then((part) => {
          if (!stopped) this.onDataRange(from, part);
        })
        .catch((err: unknown) => {
          if (stopped) return; // the document was closed meanwhile
          console.warn('Could not read the document:', err);
          showToast(
            useUiStore.getState().lang === 'ar'
              ? 'لم يعد الملف يُقرأ. أغلقه وافتحه من جديد'
              : 'The file can no longer be read. Close it and open it again',
            'problem'
          );
        });
    }

    override abort(): void {
      stopped = true;
    }
  }
  return new Parts(content.byteLength, null);
}
