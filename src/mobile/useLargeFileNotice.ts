import { useEffect, useRef } from 'react';
import { getPlatform } from '../platform';
import { largeFileLimit } from '../services/sizeLimit';
import { showToast } from '../state/uiStore';
import type { DocumentSession } from '../hooks/useDocumentSession';
import { useStrings } from './strings';

/**
 * Said once for a document that is large for this device, at its first change and not at the save: saving may not
 * succeed. Nothing is refused.
 */
export function useLargeFileNotice(session: DocumentSession): void {
  const t = useStrings();
  const told = useRef(new Set<string>());
  const doc = session.openDocs.find((d) => d.id === session.activeDocId);
  const changed = Boolean(doc && session.unsavedTabIds.has(doc.id));
  const id = doc?.id;
  const size = doc?.pdfBytes.byteLength ?? 0;

  useEffect(() => {
    if (!id || !changed || told.current.has(id)) return;
    void (async () => {
      const memory = (await getPlatform().mobile?.memory()) ?? null;
      if (size <= largeFileLimit(memory) || told.current.has(id)) return;
      told.current.add(id);
      showToast(t.largeFile, 'problem');
    })();
  }, [id, changed, size, t]);
}
