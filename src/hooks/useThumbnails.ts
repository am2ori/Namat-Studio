import { useCallback, useRef, useState } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import { extractAllPagesText, renderPageThumbnail } from '../services/pdfEngine';
import { ThumbnailQueue } from '../services/thumbnailQueue';

/**
 * Page thumbnails and the text index of the open document.
 *
 * Thumbnails are drawn only when a list asks for one (`requestThumbnail`, see LazyThumbFrame). The text
 * used by search is read in small batches in the background and `pagesTextMap` grows while it runs.
 * Both belong to one loaded document: loading another one (or clearing) makes any work still running for
 * the previous one stop and its results ignored.
 */
export function useThumbnails() {
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const [thumbnailEpoch, setThumbnailEpoch] = useState<number>(0);
  const [pagesTextMap, setPagesTextMap] = useState<Map<number, string>>(new Map());
  const taskGenRef = useRef<number>(0);
  const queueRef = useRef<ThumbnailQueue | null>(null);
  /** Set while the text of this document waits for someone to need it. */
  const textWaits = useRef<(() => void) | null>(null);
  const readTextNow = useCallback(() => {
    textWaits.current?.();
    textWaits.current = null;
  }, []);

  /**
   * Starts thumbnails and text indexing for a freshly loaded document. `textLater`: reading the text of every page also
   * reads the pictures of a scan, so for a large file on a phone it waits for `readTextNow` (search, "copy text").
   */
  const populateThumbnailsAndText = useCallback(async (doc: pdfjsLib.PDFDocumentProxy, textLater = false) => {
    const genId = ++taskGenRef.current;
    queueRef.current?.dispose();

    setThumbnails(new Array(doc.numPages).fill(''));
    setPagesTextMap(new Map());

    const queue = new ThumbnailQueue(
      (pageNumber) => renderPageThumbnail(doc, pageNumber, 180),
      (pageNumber, dataUrl) => {
        if (taskGenRef.current !== genId) return;
        setThumbnails((prev) => {
          if (prev.length !== doc.numPages || prev[pageNumber - 1] === dataUrl) return prev;
          const next = prev.slice();
          next[pageNumber - 1] = dataUrl;
          return next;
        });
      }
    );
    queueRef.current = queue;
    setThumbnailEpoch(genId);
    queue.request(1); // the first page is always needed (recent files card)

    const isStale = () => taskGenRef.current !== genId;
    textWaits.current = null;
    if (textLater) {
      await new Promise<void>((resolve) => (textWaits.current = resolve));
      if (isStale()) return;
    }
    const textMap = await extractAllPagesText(doc, {
      shouldCancel: isStale,
      onProgress: (partial) => {
        if (!isStale()) setPagesTextMap(new Map(partial));
      },
    });
    if (!isStale()) setPagesTextMap(textMap);
  }, []);

  // A new epoch means a new queue: hand out new callbacks so mounted frames ask again.
  const requestThumbnail = useCallback(
    (pageNumber: number) => queueRef.current?.request(pageNumber),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [thumbnailEpoch]
  );
  const cancelThumbnail = useCallback(
    (pageNumber: number) => queueRef.current?.cancel(pageNumber),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [thumbnailEpoch]
  );

  /** The last document was closed: stop everything and drop the thumbnails. */
  const clearThumbnails = useCallback(() => {
    taskGenRef.current++;
    queueRef.current?.dispose();
    setThumbnails([]);
  }, []);

  return {
    thumbnails,
    pagesTextMap,
    populateThumbnailsAndText,
    requestThumbnail,
    cancelThumbnail,
    clearThumbnails,
    readTextNow,
  };
}
