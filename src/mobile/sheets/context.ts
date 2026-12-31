import type { useAnnotationActions } from '../../hooks/useAnnotationActions';
import type { useCloseActions } from '../../hooks/useCloseActions';
import type { useContextMenus } from '../../hooks/useContextMenus';
import type { DocumentSession } from '../../hooks/useDocumentSession';
import type { usePageOperations } from '../../hooks/usePageOperations';
import type { useSaveActions } from '../../hooks/useSaveActions';

/** What the sheets work with: the hooks of the app. */
export interface SheetContext {
  session: DocumentSession;
  annotationOps: ReturnType<typeof useAnnotationActions>;
  pageOps: ReturnType<typeof usePageOperations>;
  saveOps: ReturnType<typeof useSaveActions>;
  closeOps: ReturnType<typeof useCloseActions>;
  contextMenus: ReturnType<typeof useContextMenus>;
}
