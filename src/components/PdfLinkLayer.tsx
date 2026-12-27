import { useEffect, useState } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import type { AppLanguage } from '../types/pdf';
import { loadPageLinks, type PageLink } from '../services/pageLinks';

interface PdfLinkLayerProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  /** Goes to a place inside the document, such as a line of its table of contents. */
  onJumpToPage: (page: number) => void;
  lang: AppLanguage;
}

/** The links of the document itself, over the text they belong to. Mounted only for pages near the screen. */
export function PdfLinkLayer({ pdfDoc, pageNumber, onJumpToPage, lang }: PdfLinkLayerProps) {
  const [links, setLinks] = useState<PageLink[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLinks([]);
    loadPageLinks(pdfDoc, pageNumber).then(
      (found) => !cancelled && setLinks(found),
      () => {} // the document was closed
    );
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pageNumber]);

  return links.map(({ x, y, width, height, url, page }, index) => {
    const label = url ?? (lang === 'ar' ? `الانتقال إلى صفحة ${page}` : `Go to page ${page}`);
    const common = {
      title: label,
      'aria-label': label,
      draggable: false,
      className: 'absolute z-[3] rounded-sm hover:bg-blue-500/15 focus-visible:outline-2 cursor-pointer',
      style: {
        left: `${x * 100}%`,
        top: `${y * 100}%`,
        width: `${width * 100}%`,
        height: `${height * 100}%`,
      },
    };
    return url ? (
      <a key={index} href={url} target="_blank" rel="noopener noreferrer" {...common} />
    ) : (
      <button key={index} type="button" onClick={() => page && onJumpToPage(page)} {...common} />
    );
  });
}
