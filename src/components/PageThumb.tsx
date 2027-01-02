/**
 * The small picture of a page in a list of pages. It shows what was put on the page: marks, signatures, whiteout and
 * the answers of a form. Made only for a page that has such things and is in sight, a moment after the last change.
 */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ImgHTMLAttributes,
  type ReactNode,
} from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import type { PageEdits } from '../services/editedThumbnail';
import type { PdfAnnotation, PdfFormField } from '../types/pdf';
import { useUiStore } from '../state/uiStore';

interface OnPage {
  annotations: PdfAnnotation[];
  formFields: PdfFormField[];
}

/** What the lists of pages are told of the open document. */
export interface ThumbSource {
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  watermark: PageEdits['watermark'] | undefined;
  pageNumbers: PageEdits['pageNumbers'] | undefined;
  /** What is on each page that has something. */
  byPage: Map<number, OnPage>;
}

const Edits = createContext<ThumbSource | null>(null);

/**
 * Tells the lists of pages inside it what is on the pages. Sorted by page once for all of them, and the same value
 * until something changes: turning to another page must not make every small picture search the whole document.
 */
export function ThumbEdits({
  pdfDoc,
  annotations,
  formFields,
  watermark,
  pageNumbers,
  children,
}: OnPage &
  Pick<ThumbSource, 'pdfDoc'> &
  Partial<Pick<ThumbSource, 'watermark' | 'pageNumbers'>> & { children: ReactNode }) {
  const byPage = useMemo(() => {
    const pages = new Map<number, OnPage>();
    const of = (n: number) => {
      let page = pages.get(n);
      if (!page) pages.set(n, (page = { annotations: [], formFields: [] }));
      return page;
    };
    for (const a of annotations) of(a.pageNumber).annotations.push(a);
    for (const f of formFields) of(f.pageNumber).formFields.push(f);
    return pages;
  }, [annotations, formFields]);
  const value = useMemo(
    () => ({ pdfDoc, watermark, pageNumbers, byPage }),
    [pdfDoc, watermark, pageNumbers, byPage]
  );
  return <Edits.Provider value={value}>{children}</Edits.Provider>;
}

/** Where a list is not told of them: none. */
const NO_WATERMARK: PageEdits['watermark'] = {
  enabled: false,
  text: '',
  color: '#000000',
  opacity: 0,
  fontSize: 40,
  diagonal: true,
};
const NO_NUMBERS: PageEdits['pageNumbers'] = { enabled: false, position: 'bottom-center', format: 'arabic' };

/** After a change of what is typed or drawn, not at every letter of it. */
const PAUSE = 400;

/** The same list as long as it holds the same things. */
function useSame<T>(items: T[]): T[] {
  const [held, setHeld] = useState(items);
  const same = items.length === held.length && items.every((item, i) => item === held[i]);
  if (!same) setHeld(items);
  return same ? held : items;
}

export function PageThumb({
  pageNumber,
  src,
  className = '',
  ...rest
}: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { pageNumber: number; src: string }) {
  const source = useContext(Edits);
  const dark = useUiStore((s) => s.nightPaperMode);
  const image = useRef<HTMLImageElement | null>(null);
  const [inSight, setInSight] = useState(false);
  const [made, setMade] = useState<{ base: string; url: string } | null>(null);
  /** The page has been in sight with what is on it now: what comes after is a change, and waits for the pause. */
  const seen = useRef(false);

  const own = source?.byPage.get(pageNumber);
  const annotations = useSame(own?.annotations ?? []);
  const formFields = useSame(own?.formFields ?? []);
  const doc = source?.pdfDoc;
  const watermark = source?.watermark;
  const pageNumbers = source?.pageNumbers;
  const edited =
    annotations.length > 0 ||
    formFields.some((f) => f.value === true || (typeof f.value === 'string' && f.value.trim() !== '')) ||
    Boolean((watermark?.enabled && watermark.text.trim()) || pageNumbers?.enabled);

  useEffect(() => {
    const el = image.current;
    if (!el) return;
    const watcher = new IntersectionObserver(
      (entries) => setInSight(entries[entries.length - 1].isIntersecting),
      {
        rootMargin: '100px',
      }
    );
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    // Coming into sight it is painted at once; a change, the first letter too, once nothing more comes.
    const pause = seen.current ? PAUSE : 0;
    seen.current = inSight;
    if (!inSight || !edited || !doc) {
      // Nothing is held for a page that is out of sight.
      setMade(null);
      return;
    }
    let wanted = true;
    const timer = window.setTimeout(() => {
      import('../services/editedThumbnail')
        .then((m) =>
          m.editedThumbnail(src, doc, pageNumber, doc.numPages, {
            annotations,
            formFields,
            watermark: watermark ?? NO_WATERMARK,
            pageNumbers: pageNumbers ?? NO_NUMBERS,
          })
        )
        .then((url) => {
          if (wanted) setMade(url === null ? null : { base: src, url });
        })
        .catch((err: unknown) => {
          // A document that was closed meanwhile is not a fault.
          if (wanted) console.error(`The small picture of page ${pageNumber} failed:`, err);
        });
    }, pause);
    return () => {
      wanted = false;
      window.clearTimeout(timer);
    };
  }, [inSight, edited, doc, src, pageNumber, annotations, formFields, watermark, pageNumbers]);

  return (
    <img
      ref={image}
      src={made?.base === src ? made.url : src}
      data-edited={made?.base === src ? '' : undefined}
      className={`${className} ${dark ? 'invert hue-rotate-180 contrast-95 brightness-95' : ''}`}
      {...rest}
    />
  );
}
